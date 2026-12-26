import { NextRequest, NextResponse } from 'next/server'
import mongoose from 'mongoose'
import { requireStoreStaffSession } from '@/lib/api-auth'
import { applyTournamentImportToEvent } from '@/lib/admin-import-tournament'
import connectDB from '@/lib/mongodb'
import League from '@/models/League'
import WeeklyEvent, {
  type PokemonTournamentSubtype,
  type WeeklyEventGame,
  type WeeklyEventKind,
  type WeeklyEventState
} from '@/models/WeeklyEvent'
import { mongoFilterByStore } from '@/lib/multitenancy/store-scope'
import { refreshTournamentDerivedCaches } from '@/lib/tournament-meta-cache'

const PRICE_MAX = 99_999_999
const PARTICIPANTS_MAX = 2048
const ROUND_NUM_MAX = 9999

function parseBody(body: unknown) {
  if (typeof body !== 'object' || body === null) return null
  return body as Record<string, unknown>
}

function readKind(v: unknown): WeeklyEventKind | null {
  if (v === 'tournament' || v === 'trade_day' || v === 'other') return v
  return null
}

function readGame(v: unknown): WeeklyEventGame | null {
  if (v === 'pokemon' || v === 'magic' || v === 'other_tcg') return v
  return null
}

function readPokemonSubtype(
  v: unknown
): PokemonTournamentSubtype | null | undefined {
  if (v === undefined || v === null || v === '') return undefined
  if (v === 'casual' || v === 'cup' || v === 'challenge') return v
  return null
}

function readState(v: unknown): WeeklyEventState | null {
  if (v === 'schedule' || v === 'running' || v === 'close') return v
  return null
}

/**
 * POST — Crea el evento de cartelera a partir de un TDF ya parseado
 * e importa jugadores y rondas, sin exigir un registro previo.
 */
export async function POST(request: NextRequest) {
  try {
    const gate = await requireStoreStaffSession()
    if (!gate.ok) return gate.response

    const body = parseBody(await request.json().catch(() => null))
    if (!body) {
      return NextResponse.json({ error: 'JSON inválido' }, { status: 400 })
    }

    const startsAtRaw = body.startsAt
    if (typeof startsAtRaw !== 'string') {
      return NextResponse.json(
        { error: 'startsAt es requerido (ISO 8601)' },
        { status: 400 }
      )
    }
    const startsAt = new Date(startsAtRaw)
    if (Number.isNaN(startsAt.getTime())) {
      return NextResponse.json({ error: 'startsAt inválido' }, { status: 400 })
    }

    const title =
      typeof body.title === 'string' ? body.title.trim().slice(0, 200) : ''
    if (!title) {
      return NextResponse.json({ error: 'Título requerido' }, { status: 400 })
    }

    const kind = readKind(body.kind) ?? 'tournament'
    const game = readGame(body.game)
    if (!game) {
      return NextResponse.json({ error: 'Juego inválido' }, { status: 400 })
    }

    const pokemonSubtype = readPokemonSubtype(body.pokemonSubtype)
    if (pokemonSubtype === null) {
      return NextResponse.json(
        { error: 'Subtipo Pokémon inválido' },
        { status: 400 }
      )
    }
    if (
      kind === 'tournament' &&
      game === 'pokemon' &&
      pokemonSubtype === undefined
    ) {
      return NextResponse.json(
        {
          error:
            'Selecciona el tipo de torneo Pokémon (casual, cup o challenge)'
        },
        { status: 400 }
      )
    }

    let priceClp = 0
    const rawPrice = body.priceClp
    if (typeof rawPrice === 'number' && Number.isFinite(rawPrice)) {
      priceClp = Math.round(rawPrice)
    } else if (typeof rawPrice === 'string' && rawPrice.trim() !== '') {
      const n = Number(rawPrice)
      if (Number.isFinite(n)) priceClp = Math.round(n)
    } else if (rawPrice !== 0 && rawPrice !== '0') {
      return NextResponse.json(
        { error: 'Indica el precio o marca el torneo como gratuito' },
        { status: 400 }
      )
    }
    if (priceClp < 0 || priceClp > PRICE_MAX) {
      return NextResponse.json(
        { error: 'Precio fuera de rango' },
        { status: 400 }
      )
    }

    const tournament =
      typeof body.tournament === 'object' && body.tournament !== null
        ? (body.tournament as Record<string, unknown>)
        : null
    const tdfPlayers = Array.isArray(tournament?.participants)
      ? tournament.participants.length
      : 0

    let maxParticipants = Math.max(tdfPlayers, 1)
    const rawMax = body.maxParticipants
    if (typeof rawMax === 'number' && Number.isFinite(rawMax)) {
      maxParticipants = Math.max(maxParticipants, Math.round(rawMax))
    } else if (typeof rawMax === 'string' && rawMax.trim() !== '') {
      const n = Number(rawMax)
      if (Number.isFinite(n)) {
        maxParticipants = Math.max(maxParticipants, Math.round(n))
      }
    }
    if (maxParticipants < 1 || maxParticipants > PARTICIPANTS_MAX) {
      return NextResponse.json(
        { error: 'Cupo máximo inválido' },
        { status: 400 }
      )
    }

    let roundNum = 0
    const rawRound = body.roundNum
    if (typeof rawRound === 'number' && Number.isFinite(rawRound)) {
      roundNum = Math.round(rawRound)
    } else if (typeof rawRound === 'string' && rawRound.trim() !== '') {
      const n = Number(rawRound)
      if (Number.isFinite(n)) roundNum = Math.round(n)
    }
    if (roundNum < 0 || roundNum > ROUND_NUM_MAX) {
      return NextResponse.json(
        { error: 'Número de ronda inválido' },
        { status: 400 }
      )
    }

    const formatNotes =
      typeof body.formatNotes === 'string'
        ? body.formatNotes.trim().slice(0, 2000)
        : ''
    const prizesNotes =
      typeof body.prizesNotes === 'string'
        ? body.prizesNotes.trim().slice(0, 2000)
        : ''
    const location =
      typeof body.location === 'string'
        ? body.location.trim().slice(0, 500)
        : ''

    let state: WeeklyEventState = tdfPlayers > 0 ? 'running' : 'schedule'
    if (body.state !== undefined) {
      const s = readState(body.state)
      if (!s) {
        return NextResponse.json(
          { error: 'Estado inválido (schedule, running o close)' },
          { status: 400 }
        )
      }
      state = s
    }

    await connectDB()

    const storeScope = mongoFilterByStore(
      gate.activeStoreOid,
      gate.primaryStoreOid ?? null
    ) as Record<string, unknown>

    let leagueOid: mongoose.Types.ObjectId | undefined = undefined
    if (
      kind === 'tournament' &&
      body.leagueId !== undefined &&
      body.leagueId !== null &&
      body.leagueId !== ''
    ) {
      const lid =
        typeof body.leagueId === 'string'
          ? body.leagueId.trim()
          : String(body.leagueId)
      if (mongoose.Types.ObjectId.isValid(lid)) {
        const lg = await League.findOne({
          _id: new mongoose.Types.ObjectId(lid),
          ...storeScope
        })
          .select('_id')
          .lean()
        if (lg) leagueOid = new mongoose.Types.ObjectId(lid)
      }
    }

    const doc = await WeeklyEvent.create({
      storeId: gate.activeStoreOid,
      startsAt,
      title,
      tournamentOrigin: 'official',
      kind,
      game,
      pokemonSubtype:
        kind === 'tournament' && game === 'pokemon'
          ? pokemonSubtype
          : undefined,
      priceClp,
      maxParticipants,
      formatNotes,
      prizesNotes,
      location,
      state,
      roundNum,
      participants: [],
      ...(leagueOid ? { leagueId: leagueOid } : {})
    })

    if (tournament && Array.isArray(tournament.participants)) {
      const imported = await applyTournamentImportToEvent(
        doc as unknown as Parameters<typeof applyTournamentImportToEvent>[0],
        tournament,
        { close: false }
      )
      if ('error' in imported) {
        await WeeklyEvent.deleteOne({ _id: doc._id })
        return NextResponse.json({ error: imported.error }, { status: 400 })
      }
      await refreshTournamentDerivedCaches(String(doc._id))
    }

    return NextResponse.json({ event: doc.toObject() }, { status: 201 })
  } catch (error) {
    console.error('POST /api/admin/events/from-tdf:', error)
    return NextResponse.json(
      { error: 'Error al crear el evento desde el TDF' },
      { status: 500 }
    )
  }
}
