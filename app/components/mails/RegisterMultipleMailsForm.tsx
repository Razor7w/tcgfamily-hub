'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useQueryClient } from '@tanstack/react-query'
import {
  Alert,
  Box,
  Button,
  Checkbox,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  LinearProgress,
  Paper,
  Stack,
  TextField,
  Typography
} from '@mui/material'
import { alpha } from '@mui/material/styles'
import Link from 'next/link'
import { useSession } from 'next-auth/react'
import { clean } from 'rut.js'
import { formatRutOnBlur, getRutFieldError } from '@/lib/rut-input'
import { useMe } from '@/hooks/useMe'
import {
  fetchMailRegisterDuplicateCheck,
  useMailBranchesForStore,
  useMailRegisterQuota,
  type MailRegisterQuota
} from '@/hooks/useMails'
import { useDashboardStoreQueryKey } from '@/hooks/use-dashboard-store-key'
import { MAIL_CONTACT_PHONE_MAX } from '@/lib/mail-contact-phone'
import { formatMailTransferFee } from '@/lib/mail-store-transfer'
import type { StoreBranchRow } from '@/lib/store-branch'
import MailBranchPicker from '@/components/mails/MailBranchPicker'

const OBS_MAX = 2000
const EMPTY_BRANCH_OPTIONS: StoreBranchRow[] = []
/** Máximo de filas en el formulario (la cuota diaria puede ser menor). */
const MAX_ROWS = 25

async function fetchMailRegisterQuota(): Promise<MailRegisterQuota> {
  const response = await fetch('/api/mail/register-quota')
  if (!response.ok) {
    const err = await response.json().catch(() => ({}))
    throw new Error(
      typeof err.error === 'string' ? err.error : 'Error al cargar cuota'
    )
  }
  return response.json()
}

export type MailRow = {
  id: string
  rut: string
  observations: string
  contactPhone: string
  branchId: string
  transferOpen: boolean
  destBranchId: string
}

function emptyMailRow(branchId = ''): MailRow {
  return {
    id: crypto.randomUUID(),
    rut: '',
    observations: '',
    contactPhone: '',
    branchId,
    transferOpen: false,
    destBranchId: ''
  }
}

function rowBranch(
  row: MailRow,
  branchOptions: StoreBranchRow[]
): StoreBranchRow | null {
  if (row.branchId) {
    const found = branchOptions.find(b => b.id === row.branchId)
    if (found) return found
  }
  return branchOptions.length === 1 ? branchOptions[0]! : null
}

function rowDestBranch(
  row: MailRow,
  branchOptions: StoreBranchRow[]
): StoreBranchRow | null {
  if (!row.transferOpen) return null
  const origin = rowBranch(row, branchOptions)
  const destOptions = branchOptions.filter(b => b.id !== origin?.id)
  if (row.destBranchId) {
    const found = destOptions.find(b => b.id === row.destBranchId)
    if (found) return found
  }
  return destOptions.length === 1 ? destOptions[0]! : null
}

function normalizeRutForApi(input: string) {
  const raw = input.trim()
  if (!raw) return ''
  try {
    return clean(raw)
  } catch {
    return raw
  }
}

function normalizeRutKey(input: string): string {
  try {
    return clean(input.trim()).toUpperCase()
  } catch {
    return input.trim().toUpperCase()
  }
}

export default function RegisterMultipleMailsForm() {
  const router = useRouter()
  const queryClient = useQueryClient()
  const { data: session, update: updateSession } = useSession()
  const { data: meProfile } = useMe()
  const needsSenderRut = !meProfile?.rut?.trim() && !session?.user?.rut?.trim()
  const storeKey = useDashboardStoreQueryKey()
  const batchProgressAnchorRef = useRef<HTMLDivElement>(null)
  const submitLockRef = useRef(false)
  const [checkingBatch, setCheckingBatch] = useState(false)
  const [submittingBatch, setSubmittingBatch] = useState(false)
  const [batchTotal, setBatchTotal] = useState(0)
  const [batchProcessed, setBatchProcessed] = useState(0)
  const [batchOk, setBatchOk] = useState(0)
  const [batchProgressPct, setBatchProgressPct] = useState(0)
  const [fromRut, setFromRut] = useState('')

  useEffect(() => {
    if (!submittingBatch) return
    const id = window.setTimeout(() => {
      batchProgressAnchorRef.current?.scrollIntoView({
        behavior: 'smooth',
        block: 'center'
      })
    }, 0)
    return () => window.clearTimeout(id)
  }, [submittingBatch])

  const {
    data: quota,
    isLoading: quotaLoading,
    isError: quotaError
  } = useMailRegisterQuota()
  const storeIdForBranches = storeKey && storeKey !== 'none' ? storeKey : null
  const { data: branchesRes, isLoading: branchesLoading } =
    useMailBranchesForStore(storeIdForBranches)
  const branchOptions = branchesRes?.branches ?? EMPTY_BRANCH_OPTIONS
  const branchRequired = Boolean(branchesRes?.required)

  const remaining = quota?.remaining ?? 0
  const limit = quota?.limit ?? 10
  const usedToday = quota?.usedToday ?? 0

  const maxRowsAllowed = useMemo(() => {
    if (quotaLoading) return 1
    if (remaining <= 0) return 1
    return Math.min(MAX_ROWS, remaining)
  }, [quotaLoading, remaining])

  const [rows, setRows] = useState<MailRow[]>([emptyMailRow()])
  const [submitSummary, setSubmitSummary] = useState<{
    ok: number
    errors: string[]
  } | null>(null)
  const [duplicateWarn, setDuplicateWarn] = useState<{
    labels: string[]
    pendingRows: MailRow[]
    quota: MailRegisterQuota
  } | null>(null)

  /** Validación en vivo: solo muestra error si hay texto (no exige blur). */
  const liveRutError = useCallback((rut: string) => {
    const t = rut.trim()
    if (!t) return null
    return getRutFieldError(rut, false)
  }, [])

  const handleRutChange = useCallback(
    (rowId: string, value: string) => {
      if (remaining <= 0 && !quotaLoading) return
      setRows(prev => {
        const idx = prev.findIndex(r => r.id === rowId)
        if (idx === -1) return prev

        const updated = prev.map((r, i) =>
          i === idx ? { ...r, rut: value } : r
        )
        const row = updated[idx]
        const err = getRutFieldError(row.rut, true)
        const isLast = idx === updated.length - 1
        const canGrow =
          !err &&
          row.rut.trim().length > 0 &&
          isLast &&
          updated.length < maxRowsAllowed

        if (canGrow) {
          return [...updated, emptyMailRow(row.branchId)]
        }
        return updated
      })
    },
    [maxRowsAllowed, remaining, quotaLoading]
  )

  const handleRutBlur = useCallback((rowId: string) => {
    setRows(prev =>
      prev.map(r =>
        r.id === rowId ? { ...r, rut: formatRutOnBlur(r.rut) } : r
      )
    )
  }, [])

  const duplicateRutIds = useMemo(() => {
    const seen = new Map<string, string>()
    const dup = new Set<string>()
    for (const row of rows) {
      const k = normalizeRutKey(row.rut)
      if (!k || getRutFieldError(row.rut, true)) continue
      if (seen.has(k)) {
        dup.add(row.id)
        dup.add(seen.get(k)!)
      } else {
        seen.set(k, row.id)
      }
    }
    return dup
  }, [rows])

  const validRowsToSubmit = useMemo(() => {
    return rows.filter(r => {
      if (!r.rut.trim()) return false
      if (getRutFieldError(r.rut, true)) return false
      if (duplicateRutIds.has(r.id)) return false
      return true
    })
  }, [rows, duplicateRutIds])

  const releaseSubmitLock = () => {
    submitLockRef.current = false
    setCheckingBatch(false)
  }

  const runBatchRegister = async (
    toRun: MailRow[],
    fresh: MailRegisterQuota,
    skipped: number,
    allowDuplicate: boolean
  ) => {
    const errors: string[] = []
    const okIds: string[] = []
    if (skipped > 0) {
      errors.push(
        `Solo se enviaron ${toRun.length} por el límite diario (${fresh.limit}/día); quedaron ${skipped} sin enviar.`
      )
    }
    let ok = 0
    setBatchTotal(toRun.length)
    setBatchProcessed(0)
    setBatchOk(0)
    setBatchProgressPct(0)
    setSubmittingBatch(true)
    try {
      for (let i = 0; i < toRun.length; i++) {
        const row = toRun[i]
        const origin = rowBranch(row, branchOptions)
        const dest = rowDestBranch(row, branchOptions)
        try {
          const res = await fetch('/api/mail', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              toRut: normalizeRutForApi(row.rut),
              ...(needsSenderRut
                ? { fromRut: normalizeRutForApi(fromRut) }
                : {}),
              observations: row.observations.trim() || undefined,
              contactPhone: row.contactPhone.trim() || undefined,
              mode: 'onlyReceptor',
              ...(storeIdForBranches ? { storeId: storeIdForBranches } : {}),
              ...(origin?.id ? { branchId: origin.id } : {}),
              ...(row.transferOpen && dest?.id
                ? { transferToBranchId: dest.id }
                : {}),
              ...(allowDuplicate ? { allowDuplicate: true } : {})
            })
          })
          const data = (await res.json().catch(() => ({}))) as {
            error?: string
          }
          if (res.ok) {
            ok += 1
            okIds.push(row.id)
            setBatchOk(ok)
            setBatchProgressPct(Math.round((ok / toRun.length) * 100))
          } else {
            const label = row.rut.trim()
            errors.push(`${label}: ${data.error || 'Error al registrar'}`)
          }
        } catch {
          errors.push(
            `${row.rut.trim()}: no se pudo confirmar el registro. Revisa si el correo ya aparece en tu lista antes de reintentar.`
          )
        }
        setBatchProcessed(i + 1)
      }
    } finally {
      setSubmittingBatch(false)
      setBatchTotal(0)
      setBatchProcessed(0)
      setBatchOk(0)
      setBatchProgressPct(0)
      if (needsSenderRut && fromRut.trim() && ok > 0) {
        await updateSession({ rut: formatRutOnBlur(fromRut) })
      }
      await queryClient.invalidateQueries({ queryKey: ['mails'] })
      await queryClient.invalidateQueries({ queryKey: ['mails', 'me'] })
      await queryClient.invalidateQueries({ queryKey: ['mail-register-quota'] })
    }

    if (okIds.length > 0) {
      setRows(prev => {
        const kept = prev.filter(r => !okIds.includes(r.id))
        const withContent = kept.filter(
          r => r.rut.trim() || r.observations.trim() || r.contactPhone.trim()
        )
        if (withContent.length === 0) return [emptyMailRow()]
        const last = withContent[withContent.length - 1]!
        if (
          last.rut.trim() &&
          !getRutFieldError(last.rut, true) &&
          withContent.length < maxRowsAllowed
        ) {
          return [...withContent, emptyMailRow(last.branchId)]
        }
        return withContent
      })
    }

    if (errors.length === 0 && ok > 0) {
      router.push('/dashboard/mail')
      return true
    }
    setSubmitSummary({ ok, errors })
    return false
  }

  const handleSubmitAll = async () => {
    if (submitLockRef.current) return
    submitLockRef.current = true
    setCheckingBatch(true)
    setSubmitSummary(null)
    let navigatingAway = false
    try {
      if (needsSenderRut && getRutFieldError(fromRut, true)) {
        setSubmitSummary({
          ok: 0,
          errors: [
            getRutFieldError(fromRut, true) ||
              'Debes indicar tu RUT emisor antes de registrar correos.'
          ]
        })
        return
      }
      const branchErrors: string[] = []
      validRowsToSubmit.forEach(row => {
        const index = rows.findIndex(r => r.id === row.id)
        const label = index >= 0 ? `Envío ${index + 1}` : row.rut.trim()
        const origin = rowBranch(row, branchOptions)
        const dest = rowDestBranch(row, branchOptions)
        if ((branchRequired || row.transferOpen) && !origin?.id) {
          branchErrors.push(`${label}: selecciona la sucursal de origen.`)
        }
        if (row.transferOpen && !dest?.id) {
          branchErrors.push(`${label}: selecciona la sucursal de destino.`)
        }
      })
      if (branchErrors.length > 0) {
        setSubmitSummary({ ok: 0, errors: branchErrors })
        return
      }
      let fresh: MailRegisterQuota
      try {
        fresh = await queryClient.fetchQuery({
          queryKey: ['mail-register-quota', storeKey],
          queryFn: fetchMailRegisterQuota,
          staleTime: 0
        })
      } catch {
        setSubmitSummary({
          ok: 0,
          errors: ['No se pudo verificar el cupo. Inténtalo de nuevo.']
        })
        return
      }
      const cap = Math.max(0, fresh.remaining)
      const toRun = validRowsToSubmit.slice(0, cap)
      if (toRun.length === 0) {
        return
      }

      const skipped = validRowsToSubmit.length - toRun.length
      const storeId =
        storeIdForBranches || (storeKey !== 'none' ? storeKey : '')

      if (!storeId) {
        setSubmitSummary({
          ok: 0,
          errors: ['No hay una tienda activa para registrar los correos.']
        })
        return
      }

      const uniqueRuts = [
        ...new Set(toRun.map(r => normalizeRutForApi(r.rut)).filter(Boolean))
      ]
      const dupLabels: string[] = []
      try {
        const checks = await Promise.all(
          uniqueRuts.map(async rutKey => {
            const check = await fetchMailRegisterDuplicateCheck(storeId, rutKey)
            return { rutKey, check }
          })
        )
        for (const { rutKey, check } of checks) {
          if (!check.duplicate) continue
          const display =
            toRun.find(r => normalizeRutForApi(r.rut) === rutKey)?.rut.trim() ||
            rutKey
          dupLabels.push(
            check.latestCode
              ? `${display} (código ${check.latestCode})`
              : display
          )
        }
      } catch {
        setSubmitSummary({
          ok: 0,
          errors: [
            'No se pudo verificar si ya registraste correos hoy a estos RUT. Inténtalo de nuevo.'
          ]
        })
        return
      }
      if (dupLabels.length > 0) {
        setDuplicateWarn({
          labels: dupLabels,
          pendingRows: toRun,
          quota: fresh
        })
        return
      }

      navigatingAway = await runBatchRegister(toRun, fresh, skipped, false)
    } finally {
      if (!navigatingAway) releaseSubmitLock()
    }
  }

  const handleConfirmDuplicateBatch = async () => {
    if (!duplicateWarn || submitLockRef.current) return
    submitLockRef.current = true
    setCheckingBatch(true)
    const { pendingRows, quota: fresh } = duplicateWarn
    const skipped = Math.max(0, validRowsToSubmit.length - pendingRows.length)
    setDuplicateWarn(null)
    let navigatingAway = false
    try {
      navigatingAway = await runBatchRegister(pendingRows, fresh, skipped, true)
    } finally {
      if (!navigatingAway) releaseSubmitLock()
    }
  }

  const quotaBlocked = !quotaLoading && remaining <= 0
  const registerCount = Math.min(validRowsToSubmit.length, remaining)
  const formBusy = checkingBatch || submittingBatch
  const rowsMissingBranch = validRowsToSubmit.some(row => {
    const origin = rowBranch(row, branchOptions)
    const dest = rowDestBranch(row, branchOptions)
    if ((branchRequired || row.transferOpen) && !origin?.id) return true
    if (row.transferOpen && !dest?.id) return true
    return false
  })

  return (
    <Stack spacing={2.5}>
      {quotaError ? (
        <Alert severity="error" variant="outlined" sx={{ borderRadius: 2 }}>
          No se pudo cargar el cupo. Recarga la página.
        </Alert>
      ) : null}

      {!quotaLoading && !quotaError ? (
        <Alert severity="info" variant="outlined" sx={{ borderRadius: 2 }}>
          Cupo hoy: {usedToday}/{limit} ·{' '}
          {remaining > 0 ? (
            <>
              {remaining} restante{remaining === 1 ? '' : 's'}
            </>
          ) : (
            <>sin cupo</>
          )}
        </Alert>
      ) : null}

      {quotaBlocked ? (
        <Alert severity="warning" variant="outlined" sx={{ borderRadius: 2 }}>
          Sin cupo: borra un envío pendiente o vuelve mañana (Chile).
        </Alert>
      ) : null}

      {needsSenderRut ? (
        <>
          <Alert severity="warning" variant="outlined" sx={{ borderRadius: 2 }}>
            Tu cuenta aún no tiene RUT. Indica <strong>tu</strong> RUT emisor
            (no el del receptor); se guardará en tu perfil y no podrás cambiarlo
            después. <Link href="/dashboard/perfil">Ir al perfil</Link>
          </Alert>
          <TextField
            label="Tu RUT emisor"
            placeholder="12.345.678-9"
            value={fromRut}
            onChange={e => setFromRut(e.target.value)}
            onBlur={() => setFromRut(formatRutOnBlur(fromRut))}
            error={
              Boolean(fromRut.trim()) &&
              getRutFieldError(fromRut, false) !== null
            }
            helperText={
              getRutFieldError(fromRut, false) ??
              'Debe ser tu RUT personal, distinto al de los receptores. Una sola vez.'
            }
            size="small"
            required
            disabled={quotaBlocked || formBusy}
            inputProps={{ maxLength: 20 }}
          />
        </>
      ) : null}

      {submittingBatch ? (
        <Box
          ref={batchProgressAnchorRef}
          sx={{
            width: '100%',
            scrollMarginTop: { xs: 16, sm: 24 }
          }}
        >
          <LinearProgress
            variant="determinate"
            value={batchProgressPct}
            sx={{ borderRadius: 1, height: 8 }}
          />
          <Typography
            variant="caption"
            color="text.secondary"
            sx={{ mt: 1, display: 'block' }}
          >
            Enviando… {batchOk} de {batchTotal} correctos ({batchProgressPct}
            %). Paso {batchProcessed} de {batchTotal}.
          </Typography>
        </Box>
      ) : null}

      {submitSummary ? (
        <Alert
          severity={submitSummary.errors.length ? 'warning' : 'success'}
          variant="outlined"
          sx={{ borderRadius: 2 }}
        >
          {submitSummary.errors.length === 0 ? (
            <>Se registraron {submitSummary.ok} correo(s).</>
          ) : (
            <Box component="span">
              Registrados: {submitSummary.ok}. Fallos:{' '}
              {submitSummary.errors.length}.
              <Box component="ul" sx={{ m: 0, mt: 1, pl: 2.5 }}>
                {submitSummary.errors.map((e, i) => (
                  <Typography key={i} component="li" variant="body2">
                    {e}
                  </Typography>
                ))}
              </Box>
            </Box>
          )}
        </Alert>
      ) : null}

      <Stack spacing={2}>
        {rows.map((row, index) => {
          const dup = duplicateRutIds.has(row.id)
          const rutErr = liveRutError(row.rut)

          return (
            <Paper
              key={row.id}
              elevation={0}
              variant="outlined"
              sx={{
                p: { xs: 2, sm: 2.25 },
                borderRadius: 2,
                borderColor: t =>
                  dup
                    ? alpha(t.palette.warning.main, 0.45)
                    : alpha(t.palette.text.primary, 0.1),
                bgcolor: t => alpha(t.palette.background.paper, 0.9),
                transition: 'border-color 0.2s ease'
              }}
            >
              <Stack spacing={1.75}>
                <Stack direction="row" alignItems="center" spacing={1}>
                  <Box
                    sx={{
                      width: 28,
                      height: 28,
                      borderRadius: 1,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontSize: 13,
                      fontWeight: 800,
                      bgcolor: t => alpha(t.palette.primary.main, 0.12),
                      color: 'primary.main'
                    }}
                  >
                    {index + 1}
                  </Box>
                  <Typography variant="subtitle2" fontWeight={700}>
                    Envío {index + 1}
                  </Typography>
                </Stack>

                {branchRequired ||
                branchOptions.length > 0 ||
                branchesLoading ? (
                  <MailBranchPicker
                    options={branchOptions}
                    value={rowBranch(row, branchOptions)}
                    onChange={value =>
                      setRows(prev =>
                        prev.map(r =>
                          r.id === row.id
                            ? {
                                ...r,
                                branchId: value?.id ?? '',
                                destBranchId:
                                  r.destBranchId && r.destBranchId !== value?.id
                                    ? r.destBranchId
                                    : ''
                              }
                            : r
                        )
                      )
                    }
                    label="Sucursal"
                    required={branchRequired || row.transferOpen}
                    helperText="Local donde entregarás este correo."
                    disabled={quotaBlocked || branchesLoading || formBusy}
                    loading={branchesLoading}
                  />
                ) : null}

                {branchOptions.length > 1 ? (
                  <Box>
                    <FormControlLabel
                      control={
                        <Checkbox
                          checked={row.transferOpen}
                          onChange={(_, checked) =>
                            setRows(prev =>
                              prev.map(r =>
                                r.id === row.id
                                  ? {
                                      ...r,
                                      transferOpen: checked,
                                      destBranchId: checked
                                        ? r.destBranchId
                                        : ''
                                    }
                                  : r
                              )
                            )
                          }
                          disabled={quotaBlocked || formBusy}
                        />
                      }
                      label="Enviar este correo a otra sucursal"
                    />
                    {row.transferOpen ? (
                      <Stack spacing={1.5} sx={{ mt: 1 }}>
                        <Alert
                          severity="info"
                          variant="outlined"
                          sx={{ borderRadius: 2 }}
                        >
                          El traslado entre sucursales tiene un costo de{' '}
                          <strong>{formatMailTransferFee()}</strong>, que se
                          paga en tienda. Después queda en camino a la sucursal
                          de destino.
                        </Alert>
                        <MailBranchPicker
                          options={branchOptions.filter(
                            b => b.id !== rowBranch(row, branchOptions)?.id
                          )}
                          value={rowDestBranch(row, branchOptions)}
                          onChange={value =>
                            setRows(prev =>
                              prev.map(r =>
                                r.id === row.id
                                  ? { ...r, destBranchId: value?.id ?? '' }
                                  : r
                              )
                            )
                          }
                          label="Sucursal de destino"
                          required
                          helperText={
                            rowBranch(row, branchOptions)
                              ? 'Hacia dónde irá este paquete después de ingresarlo.'
                              : 'Primero elige el local donde tú entregarás este correo.'
                          }
                          disabled={
                            quotaBlocked ||
                            formBusy ||
                            !rowBranch(row, branchOptions)?.id
                          }
                        />
                      </Stack>
                    ) : null}
                  </Box>
                ) : null}

                <TextField
                  label="RUT receptor"
                  placeholder="12.345.678-5"
                  value={row.rut}
                  onChange={e => handleRutChange(row.id, e.target.value)}
                  onBlur={() => handleRutBlur(row.id)}
                  error={!!rutErr || dup}
                  helperText={
                    dup ? 'RUT duplicado en esta lista' : (rutErr ?? undefined)
                  }
                  size="small"
                  fullWidth
                  autoComplete="off"
                  disabled={quotaBlocked || quotaLoading || formBusy}
                  inputProps={{ maxLength: 20, inputMode: 'text' }}
                />

                <TextField
                  label="Teléfono del receptor (opcional)"
                  placeholder="+56 9 1234 5678"
                  value={row.contactPhone}
                  onChange={e =>
                    setRows(prev =>
                      prev.map(r =>
                        r.id === row.id
                          ? {
                              ...r,
                              contactPhone: e.target.value.slice(
                                0,
                                MAIL_CONTACT_PHONE_MAX
                              )
                            }
                          : r
                      )
                    )
                  }
                  size="small"
                  fullWidth
                  autoComplete="tel"
                  disabled={quotaBlocked || quotaLoading || formBusy}
                  helperText="Número de quien retira el correo."
                  inputProps={{
                    maxLength: MAIL_CONTACT_PHONE_MAX,
                    inputMode: 'tel'
                  }}
                />

                <TextField
                  label="Comentarios (opcional)"
                  placeholder="Ej. descripción del envío…"
                  value={row.observations}
                  onChange={e =>
                    setRows(prev =>
                      prev.map(r =>
                        r.id === row.id
                          ? {
                              ...r,
                              observations: e.target.value.slice(0, OBS_MAX)
                            }
                          : r
                      )
                    )
                  }
                  multiline
                  minRows={2}
                  size="small"
                  fullWidth
                  disabled={quotaBlocked || quotaLoading || formBusy}
                  helperText={`${row.observations.length}/${OBS_MAX}`}
                  inputProps={{ maxLength: OBS_MAX }}
                />
              </Stack>
            </Paper>
          )
        })}
      </Stack>

      {!quotaBlocked &&
      rows.length >= maxRowsAllowed &&
      maxRowsAllowed < MAX_ROWS ? (
        <Alert severity="warning" variant="outlined">
          Máximo de filas según cupo hoy ({maxRowsAllowed}).
        </Alert>
      ) : null}

      {!quotaBlocked && rows.length >= MAX_ROWS ? (
        <Alert severity="warning" variant="outlined">
          Máximo {MAX_ROWS} filas por sesión.
        </Alert>
      ) : null}

      <Stack
        direction={{ xs: 'column', sm: 'row' }}
        spacing={1.5}
        justifyContent="flex-end"
        sx={{ pt: 1 }}
      >
        <Button
          variant="outlined"
          type="button"
          onClick={() => router.push('/dashboard/mail')}
          disabled={formBusy}
        >
          Volver a mis correos
        </Button>
        <Button
          variant="contained"
          onClick={handleSubmitAll}
          disabled={
            formBusy ||
            quotaLoading ||
            quotaError ||
            quotaBlocked ||
            validRowsToSubmit.length === 0 ||
            duplicateRutIds.size > 0 ||
            registerCount === 0 ||
            rowsMissingBranch
          }
        >
          {submittingBatch
            ? 'Registrando…'
            : checkingBatch
              ? 'Verificando…'
              : `Registrar todos (${registerCount})`}
        </Button>
      </Stack>

      <Dialog
        open={duplicateWarn !== null}
        onClose={() => (!formBusy ? setDuplicateWarn(null) : undefined)}
        aria-labelledby="multi-mail-duplicate-title"
        fullWidth
        maxWidth="sm"
      >
        <DialogTitle id="multi-mail-duplicate-title">
          Posibles correos duplicados
        </DialogTitle>
        <DialogContent>
          <Alert severity="warning" sx={{ mb: 1.5 }}>
            Hoy ya registraste correo(s) a estos RUT en esta tienda:
          </Alert>
          <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
            {(duplicateWarn?.labels ?? []).map(label => (
              <Typography key={label} component="li" variant="body2">
                {label}
              </Typography>
            ))}
          </Box>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 2 }}>
            ¿Seguro que deseas registrar estos envíos de todas formas?
          </Typography>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setDuplicateWarn(null)} disabled={formBusy}>
            Cancelar
          </Button>
          <Button
            variant="contained"
            color="warning"
            disabled={formBusy}
            onClick={() => void handleConfirmDuplicateBatch()}
          >
            Sí, registrar igual
          </Button>
        </DialogActions>
      </Dialog>
    </Stack>
  )
}
