import { NextRequest, NextResponse } from 'next/server'
import mongoose from 'mongoose'
import { auth } from '@/auth'
import {
  requireStoreStaffSession,
  resolveMailRegisterStoreOid
} from '@/lib/api-auth'
import connectDB from '@/lib/mongodb'
import Mail from '@/models/Mails'
import User from '@/models/User'
import { validate as validateRut } from 'rut.js'
import {
  countMailsRegisteredTodayBySenderForStore,
  findSenderMailsToRutTodayForStore,
  getMailRegisterDailyLimitForStore
} from '@/lib/mail-register-daily'
import { mongoFilterByStore } from '@/lib/multitenancy/store-scope'
import { MAIL_BRANCH_TRANSFER_FEE_CLP } from '@/lib/mail-store-transfer'
import { memoPrimaryTcgfamilyStoreObjectId } from '@/lib/multitenancy/primary-store'
import { validateMailStatusTransition } from '@/lib/mail-status-transitions'
import {
  listMailIdsForAdmin,
  listMailsForAdmin,
  MAIL_LIST_DEFAULT_LIMIT,
  MAIL_LIST_IDS_MAX_LIMIT,
  MAIL_LIST_MAX_LIMIT,
  parseMailAdminListFiltersFromSearchParams
} from '@/lib/mail-admin-list'
import { normalizeMailContactPhone } from '@/lib/mail-contact-phone'
import {
  listActiveBranchesForStore,
  resolveMailBranchIdForStore
} from '@/lib/store-branch'
import {
  findUserByRut,
  formatMailRut,
  generateNextMailCode,
  isMailDuplicateKeyError
} from '@/lib/mail-create'
import {
  applyUserRutOnceToDoc,
  linkTeamInvitesAfterRutAssign,
  userHasAssignedRut
} from '@/lib/assign-user-rut'
import { rutCompareKey } from '@/lib/mail-recipient-filter'

function parsePositiveInt(
  raw: string | null,
  fallback: number,
  max: number
): number {
  if (raw === null || raw.trim() === '') return fallback
  const n = Number.parseInt(raw, 10)
  if (!Number.isFinite(n) || n <= 0) return fallback
  return Math.min(n, max)
}

// GET - listar mails (staff) con paginación y filtros
export async function GET(request: NextRequest) {
  try {
    const gate = await requireStoreStaffSession()
    if (!gate.ok) return gate.response
    await connectDB()

    const scope = mongoFilterByStore(
      gate.activeStoreOid,
      gate.primaryStoreOid ?? null
    ) as Record<string, unknown>

    const { searchParams } = new URL(request.url)
    const idsOnly =
      searchParams.get('idsOnly') === '1' ||
      searchParams.get('idsOnly') === 'true'

    const filters = parseMailAdminListFiltersFromSearchParams(searchParams)

    if (idsOnly) {
      const limit = parsePositiveInt(
        searchParams.get('limit'),
        MAIL_LIST_IDS_MAX_LIMIT,
        MAIL_LIST_IDS_MAX_LIMIT
      )
      const result = await listMailIdsForAdmin({
        storeScope: scope,
        filters,
        limit
      })
      return NextResponse.json(result, { status: 200 })
    }

    const limit = parsePositiveInt(
      searchParams.get('limit'),
      MAIL_LIST_DEFAULT_LIMIT,
      MAIL_LIST_MAX_LIMIT
    )
    const page = parsePositiveInt(searchParams.get('page'), 1, 10_000)

    const result = await listMailsForAdmin({
      storeScope: scope,
      filters,
      page,
      limit
    })

    return NextResponse.json(result, { status: 200 })
  } catch (error) {
    console.error('Error al obtener mails:', error)
    return NextResponse.json(
      { error: 'Error al obtener mails' },
      { status: 500 }
    )
  }
}

// POST - crear mail
export async function POST(request: NextRequest) {
  try {
    const session = await auth()
    if (!session) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 401 })
    }

    const body = await request.json()
    const {
      fromUserId,
      toUserId,
      toRut,
      fromRut: rawFromRut,
      isRecived,
      isRecivedInStore,
      observations,
      contactPhone,
      mode: rawMode,
      storeId: rawStoreId,
      branchId: rawBranchId,
      transferToBranchId: rawTransferToBranchId,
      allowDuplicate: rawAllowDuplicate
    } = body

    /** Admin: `all` = emisor/destinatario por ID (panel). `onlyReceptor` = como usuario (solo toRut). */
    const createMode = rawMode === 'onlyReceptor' ? 'onlyReceptor' : 'all'

    let activeStoreOid: mongoose.Types.ObjectId
    let primaryStoreOid: mongoose.Types.ObjectId | null
    let adminFullCreate = false

    if (createMode === 'all') {
      const staffGate = await requireStoreStaffSession()
      if (!staffGate.ok) return staffGate.response
      activeStoreOid = staffGate.activeStoreOid
      primaryStoreOid = staffGate.primaryStoreOid ?? null
      adminFullCreate = true
    } else {
      const storeGate = await resolveMailRegisterStoreOid(session, rawStoreId)
      if (!storeGate.ok) return storeGate.response
      activeStoreOid = storeGate.activeStoreOid
      await connectDB()
      primaryStoreOid = await memoPrimaryTcgfamilyStoreObjectId()
    }

    await connectDB()

    const OBS_MAX = 2000
    const normalizeObs = (v: unknown) => {
      if (typeof v !== 'string') return ''
      return v.trim().slice(0, OBS_MAX)
    }

    let resolvedFromUserId: string | null = null
    let resolvedToUserId: string | null = null
    let resolvedToRut: string | null = null
    let resolvedFromRut: string | null = null
    /** Evita un segundo `findById` cuando el emisor ya se cargó desde la sesión. */
    let cachedFromUser: InstanceType<typeof User> | null = null
    /** Evita `findById` del receptor cuando ya se resolvió con `findUserByRut`. */
    let cachedToUserFromRut: InstanceType<typeof User> | null = null

    if (adminFullCreate) {
      // Admin en panel: emisor y destinatario por ID
      if (!fromUserId || !toUserId) {
        return NextResponse.json(
          { error: 'fromUserId y toUserId son requeridos' },
          { status: 400 }
        )
      }
      resolvedFromUserId = String(fromUserId)
      resolvedToUserId = String(toUserId)
    } else {
      // Usuario, o admin con mode "onlyReceptor": solo RUT del receptor (emisor = sesión)
      const sessionUserId = session.user.id as string | undefined
      if (!sessionUserId) {
        return NextResponse.json({ error: 'No autorizado' }, { status: 401 })
      }
      if (!toRut || typeof toRut !== 'string') {
        return NextResponse.json(
          { error: 'toRut es requerido' },
          { status: 400 }
        )
      }
      if (!validateRut(toRut)) {
        return NextResponse.json({ error: 'RUT inválido' }, { status: 400 })
      }
      const fromUser = await User.findById(sessionUserId)
      if (!fromUser) {
        return NextResponse.json(
          { error: 'Usuario emisor no encontrado' },
          { status: 404 }
        )
      }

      if (!userHasAssignedRut(fromUser.rut)) {
        const fromRutInput =
          typeof rawFromRut === 'string' ? rawFromRut.trim() : ''
        if (!fromRutInput) {
          return NextResponse.json(
            {
              error:
                'Debes asignar tu RUT emisor antes de registrar un correo. Puedes hacerlo aquí o en tu perfil (una sola vez).',
              code: 'SENDER_RUT_REQUIRED'
            },
            { status: 400 }
          )
        }
        if (rutCompareKey(fromRutInput) === rutCompareKey(toRut)) {
          return NextResponse.json(
            {
              error: 'El RUT emisor no puede ser el mismo que el del receptor.',
              code: 'SENDER_RUT_SAME_AS_RECIPIENT'
            },
            { status: 400 }
          )
        }
        const assigned = await applyUserRutOnceToDoc(fromUser, fromRutInput, {
          required: true
        })
        if (!assigned.ok) {
          return NextResponse.json(
            { error: assigned.error, code: 'SENDER_RUT_ASSIGN_FAILED' },
            { status: assigned.status }
          )
        }
        await fromUser.save()
        if (assigned.assigned) {
          await linkTeamInvitesAfterRutAssign(
            String(fromUser._id),
            assigned.rut
          )
        }
      }

      cachedFromUser = fromUser
      resolvedFromUserId = String(fromUser._id)
      resolvedFromRut = formatMailRut(String(fromUser.rut ?? ''))
      resolvedToRut = formatMailRut(toRut)
      const maybeUser = await findUserByRut(toRut)
      cachedToUserFromRut = maybeUser
      resolvedToUserId = maybeUser ? String(maybeUser._id) : null
    }

    // Validar que fromUserId y toUserId sean diferentes
    if (resolvedToUserId && resolvedFromUserId === resolvedToUserId) {
      return NextResponse.json(
        { error: 'No puedes enviar un correo a ti mismo' },
        { status: 400 }
      )
    }

    // Validar existencia de IDs (admin) o resueltos (usuario)
    const fromUser =
      cachedFromUser &&
      String(cachedFromUser._id) === String(resolvedFromUserId)
        ? cachedFromUser
        : await User.findById(resolvedFromUserId)
    if (!fromUser) {
      return NextResponse.json(
        { error: `El usuario con ID ${resolvedFromUserId} no existe` },
        { status: 404 }
      )
    }
    let toUser: { rut?: unknown } | null = null
    if (resolvedToUserId) {
      toUser =
        cachedToUserFromRut &&
        String(cachedToUserFromRut._id) === String(resolvedToUserId)
          ? cachedToUserFromRut
          : await User.findById(resolvedToUserId)
      if (!toUser) {
        return NextResponse.json(
          { error: `El usuario con ID ${resolvedToUserId} no existe` },
          { status: 404 }
        )
      }
    }
    if (adminFullCreate) {
      resolvedToRut = String(toUser?.rut ?? '').trim()
      if (!resolvedToRut) {
        return NextResponse.json(
          { error: 'El destinatario no tiene RUT informado' },
          { status: 400 }
        )
      }
      const fromRutRaw = String(fromUser.rut ?? '').trim()
      if (!fromRutRaw) {
        return NextResponse.json(
          { error: 'El emisor no tiene RUT informado' },
          { status: 400 }
        )
      }
      resolvedFromRut = formatMailRut(fromRutRaw)
    }
    if (!resolvedToRut) {
      return NextResponse.json({ error: 'toRut es requerido' }, { status: 400 })
    }
    if (!resolvedFromRut) {
      return NextResponse.json(
        { error: 'fromRut es requerido' },
        { status: 400 }
      )
    }

    if (!adminFullCreate) {
      const [usedToday, dailyLimit] = await Promise.all([
        countMailsRegisteredTodayBySenderForStore(
          session.user.id as string,
          activeStoreOid,
          primaryStoreOid
        ),
        getMailRegisterDailyLimitForStore(activeStoreOid.toString())
      ])
      if (usedToday >= dailyLimit) {
        return NextResponse.json(
          {
            error: `Límite diario alcanzado: máximo ${dailyLimit} correo${dailyLimit === 1 ? '' : 's'} por día (hora Chile).`
          },
          { status: 429 }
        )
      }

      if (rawAllowDuplicate !== true && resolvedFromUserId && resolvedToRut) {
        const duplicate = await findSenderMailsToRutTodayForStore({
          fromUserId: resolvedFromUserId,
          toRut: resolvedToRut,
          activeStoreOid,
          primaryStoreOid
        })
        if (duplicate.count > 0) {
          return NextResponse.json(
            {
              error: duplicate.latestCode
                ? `Ya registraste hoy un correo a este RUT (código ${duplicate.latestCode}).`
                : 'Ya registraste hoy un correo a este RUT.',
              code: 'DUPLICATE_TODAY',
              count: duplicate.count,
              latestCode: duplicate.latestCode ?? null
            },
            { status: 409 }
          )
        }
      }
    }

    // Crear el mail (con ID público correlativo por día)
    const adminCreateIsRecived = adminFullCreate
      ? Boolean(isRecived ?? false)
      : false
    const adminCreateInStore = adminFullCreate
      ? Boolean(isRecivedInStore ?? false)
      : false
    const createStatusError = validateMailStatusTransition({
      nextIsRecived: adminCreateIsRecived,
      nextIsRecivedInStore: adminCreateInStore
    })
    if (createStatusError) {
      return NextResponse.json({ error: createStatusError }, { status: 400 })
    }

    const branchGate = await resolveMailBranchIdForStore({
      storeOid: activeStoreOid,
      branchIdRaw: rawBranchId
    })
    if (!branchGate.ok) {
      return NextResponse.json(
        { error: branchGate.error },
        { status: branchGate.status }
      )
    }

    const transferToBranchRaw =
      typeof rawTransferToBranchId === 'string'
        ? rawTransferToBranchId.trim()
        : ''
    let transferDoc: Record<string, unknown> | null = null
    if (transferToBranchRaw) {
      if (!branchGate.branchOid) {
        return NextResponse.json(
          { error: 'Elige el local donde tú entregarás el correo' },
          { status: 400 }
        )
      }
      if (!mongoose.Types.ObjectId.isValid(transferToBranchRaw)) {
        return NextResponse.json(
          { error: 'Sucursal de destino inválida' },
          { status: 400 }
        )
      }
      if (transferToBranchRaw === branchGate.branchOid.toString()) {
        return NextResponse.json(
          { error: 'La sucursal de destino debe ser distinta a la de origen' },
          { status: 400 }
        )
      }
      const branches = await listActiveBranchesForStore(activeStoreOid)
      const originBranch = branches.find(
        b => b.id === branchGate.branchOid!.toString()
      )
      const destBranch = branches.find(b => b.id === transferToBranchRaw)
      if (!originBranch || !destBranch) {
        return NextResponse.json(
          { error: 'La sucursal de destino no pertenece a esta tienda' },
          { status: 400 }
        )
      }
      transferDoc = {
        status: 'requested',
        feeClp: MAIL_BRANCH_TRANSFER_FEE_CLP,
        originBranchId: branchGate.branchOid,
        originBranchName: originBranch.name.trim(),
        destinationBranchId: new mongoose.Types.ObjectId(destBranch.id),
        destinationBranchName: destBranch.name.trim()
      }
    }

    let savedMail: { _id: unknown } | null = null
    let lastError: unknown = null
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        const code = await generateNextMailCode(activeStoreOid, primaryStoreOid)
        const newMail = new Mail({
          storeId: activeStoreOid,
          ...(branchGate.branchOid ? { branchId: branchGate.branchOid } : {}),
          code,
          fromUserId: resolvedFromUserId,
          fromRut: resolvedFromRut,
          ...(resolvedToUserId ? { toUserId: resolvedToUserId } : {}),
          toRut: resolvedToRut,
          isRecived: adminCreateIsRecived,
          isRecivedInStore: adminCreateInStore,
          statusUpdatedAt: new Date(),
          ...(adminCreateInStore ? { receivedInStoreAt: new Date() } : {}),
          ...(transferDoc ? { transfer: transferDoc } : {}),
          observations: adminFullCreate
            ? normalizeObs(observations ?? '')
            : normalizeObs(observations),
          contactPhone: normalizeMailContactPhone(contactPhone)
        })
        savedMail = (await newMail.save()) as unknown as { _id: unknown }
        lastError = null
        break
      } catch (e: unknown) {
        lastError = e
        // Carrera entre requests o índices viejos: reintentar
        if (isMailDuplicateKeyError(e)) continue
        throw e
      }
    }
    if (!savedMail) {
      console.error('Error al crear mail (reintentos agotados):', lastError)
      return NextResponse.json(
        { error: 'Error al crear mail' },
        { status: 500 }
      )
    }

    // Retornar el mail con los datos poblados
    const populatedMail = await Mail.findById(savedMail._id)
      .populate('fromUserId', 'name rut')
      .populate('toUserId', 'name rut')
      .lean()

    return NextResponse.json({ mail: populatedMail }, { status: 201 })
  } catch (error) {
    console.error('Error al crear mail:', error)
    return NextResponse.json({ error: 'Error al crear mail' }, { status: 500 })
  }
}
