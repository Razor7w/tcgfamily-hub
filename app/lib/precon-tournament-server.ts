import type { Types } from 'mongoose'
import connectDB from '@/lib/mongodb'
import {
  emptyPreconCommanderDamage,
  preconStartingLives
} from '@/lib/precon-pairing'
import {
  parsePreconTournament,
  preconPublicEvent,
  readPreconReportCommanderDamage,
  readPreconReportLives,
  readPreconReportPoints,
  type PreconPublicEvent,
  type SavedPrecon,
  type SavedPreconResponse
} from '@/lib/precon-tournament'
import type { PreconTableResult } from '@/lib/precon-pairing'
import PreconTournament, {
  type IPreconTournament
} from '@/models/PreconTournament'

function isDuplicateKey(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 11000
  )
}

export function preconTournamentResponse(
  doc: IPreconTournament | null
): SavedPreconResponse | null {
  if (!doc) return null
  const parsed = parsePreconTournament({
    names: doc.names,
    rounds: doc.rounds,
    settings: doc.settings,
    closed: doc.closed,
    tieOrder: doc.tieOrder,
    dropped: doc.dropped,
    droppedRound: doc.droppedRound
  })
  return {
    ...parsed,
    updatedAt: doc.updatedAt ? doc.updatedAt.getTime() : null
  }
}

export function preconPublicEventFromDoc(
  doc: IPreconTournament | null
): PreconPublicEvent | null {
  const tournament = preconTournamentResponse(doc)
  if (!tournament) return null
  return preconPublicEvent(tournament, tournament.updatedAt)
}

function samePoints(left: readonly number[], right: readonly number[]) {
  return (
    left.length === right.length &&
    left.every((point, index) => point === right[index])
  )
}

export function mergePreconAdminSave(
  stored: SavedPrecon,
  incoming: SavedPrecon,
  previous: SavedPrecon | null
): SavedPrecon {
  if (stored.rounds.length !== incoming.rounds.length) {
    return incoming
  }
  return {
    ...incoming,
    rounds: incoming.rounds.map((round, roundIndex) => {
      const storedRound = stored.rounds[roundIndex]
      const previousRound = previous?.rounds[roundIndex]
      if (!storedRound) return round
      return {
        ...round,
        results: round.results.map((result, tableIndex) => {
          const storedResult = storedRound.results[tableIndex]
          if (!storedResult) return result
          const lives =
            storedResult.lives.length === result.lives.length
              ? storedResult.lives
              : result.lives
          const commanderDamage =
            storedResult.commanderDamage.length === result.lives.length
              ? storedResult.commanderDamage
              : result.commanderDamage
          const previousResult = previousRound?.results[tableIndex]
          const adminUntouched =
            previousResult !== undefined &&
            result.finished === previousResult.finished &&
            samePoints(result.points, previousResult.points)
          if (adminUntouched && storedResult.finished && !result.finished) {
            return { ...storedResult, lives, commanderDamage }
          }
          return { ...result, lives, commanderDamage }
        })
      }
    })
  }
}

export async function reportPreconTable(
  storeId: Types.ObjectId,
  input: { round?: unknown; tableIndex?: unknown; points?: unknown }
): Promise<{ event: PreconPublicEvent } | { error: string; status: number }> {
  await connectDB()
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const doc = await PreconTournament.findOne({ storeId })
    if (!doc) {
      return { error: 'Todavía no hay un torneo en curso.', status: 404 }
    }
    const draft = parsePreconTournament({
      names: doc.names,
      rounds: doc.rounds,
      settings: doc.settings,
      closed: doc.closed,
      tieOrder: doc.tieOrder,
      dropped: doc.dropped,
      droppedRound: doc.droppedRound
    })
    if (draft.closed) {
      return { error: 'El torneo ya está cerrado.', status: 409 }
    }
    const roundNumber =
      typeof input.round === 'number' ? input.round : Number(input.round)
    const tableIndex =
      typeof input.tableIndex === 'number'
        ? input.tableIndex
        : Number(input.tableIndex)
    if (roundNumber !== draft.rounds.length) {
      return {
        error: 'Esa ronda ya no es la actual. Vuelve a elegir tu mesa.',
        status: 409
      }
    }
    const round = draft.rounds[draft.rounds.length - 1]
    if (
      !round ||
      !Number.isInteger(tableIndex) ||
      tableIndex < 0 ||
      tableIndex >= round.tables.length
    ) {
      return { error: 'Esa mesa no existe.', status: 400 }
    }
    const seats = round.tables[tableIndex] ?? []
    const points = readPreconReportPoints(input.points, seats.length)
    if (!points) {
      return {
        error: 'Anota un puntaje entero para cada jugador.',
        status: 400
      }
    }
    const current = round.results[tableIndex]
    if (current?.finished) {
      return {
        error: 'Esta mesa ya reportó su resultado.',
        status: 409
      }
    }
    const nextResult: PreconTableResult = {
      points,
      finished: true,
      lives: current?.lives ?? preconStartingLives(seats.length),
      commanderDamage:
        current?.commanderDamage ?? emptyPreconCommanderDamage(seats.length)
    }
    const nextRounds = draft.rounds.map((entry, index) =>
      index === draft.rounds.length - 1
        ? {
            ...entry,
            results: entry.results.map((result, resultIndex) =>
              resultIndex === tableIndex ? nextResult : result
            )
          }
        : entry
    )
    const updated = await PreconTournament.updateOne(
      { _id: doc._id, updatedAt: doc.updatedAt },
      { $set: { rounds: nextRounds } }
    )
    if (updated.modifiedCount === 1) {
      const fresh = await PreconTournament.findById(doc._id)
      const event = preconPublicEventFromDoc(fresh)
      if (!event) {
        return { error: 'No se pudo leer el resultado.', status: 500 }
      }
      return { event }
    }
  }
  return {
    error: 'Otra mesa guardó al mismo tiempo. Inténtalo de nuevo.',
    status: 409
  }
}

export async function changePreconLife(
  storeId: Types.ObjectId,
  input: {
    round?: unknown
    tableIndex?: unknown
    lives?: unknown
    commanderDamage?: unknown
  }
): Promise<{ event: PreconPublicEvent } | { error: string; status: number }> {
  await connectDB()
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const doc = await PreconTournament.findOne({ storeId })
    if (!doc) {
      return { error: 'Todavía no hay un torneo en curso.', status: 404 }
    }
    const draft = parsePreconTournament({
      names: doc.names,
      rounds: doc.rounds,
      settings: doc.settings,
      closed: doc.closed,
      tieOrder: doc.tieOrder,
      dropped: doc.dropped,
      droppedRound: doc.droppedRound
    })
    if (draft.closed) {
      return { error: 'El torneo ya está cerrado.', status: 409 }
    }
    const roundNumber =
      typeof input.round === 'number' ? input.round : Number(input.round)
    const tableIndex =
      typeof input.tableIndex === 'number'
        ? input.tableIndex
        : Number(input.tableIndex)
    if (roundNumber !== draft.rounds.length) {
      return {
        error: 'Esa ronda ya no es la actual. Vuelve a elegir tu mesa.',
        status: 409
      }
    }
    const round = draft.rounds[draft.rounds.length - 1]
    if (
      !round ||
      !Number.isInteger(tableIndex) ||
      tableIndex < 0 ||
      tableIndex >= round.tables.length
    ) {
      return { error: 'Esa mesa no existe.', status: 400 }
    }
    const seats = round.tables[tableIndex] ?? []
    const current = round.results[tableIndex]
    if (current?.finished) {
      return {
        error: 'Esta mesa ya terminó. Las vidas quedan como estaban.',
        status: 409
      }
    }
    const lives = readPreconReportLives(input.lives, seats.length)
    if (!lives) {
      return { error: 'No se pudieron guardar las vidas.', status: 400 }
    }
    const commanderDamage =
      input.commanderDamage === undefined
        ? (current?.commanderDamage ?? emptyPreconCommanderDamage(seats.length))
        : readPreconReportCommanderDamage(input.commanderDamage, seats.length)
    if (!commanderDamage) {
      return {
        error: 'No se pudo guardar el daño de comandante.',
        status: 400
      }
    }
    const nextResult: PreconTableResult = {
      points: current?.points ?? seats.map(() => 0),
      finished: false,
      lives,
      commanderDamage
    }
    const nextRounds = draft.rounds.map((entry, index) =>
      index === draft.rounds.length - 1
        ? {
            ...entry,
            results: entry.results.map((result, resultIndex) =>
              resultIndex === tableIndex ? nextResult : result
            )
          }
        : entry
    )
    const updated = await PreconTournament.updateOne(
      { _id: doc._id, updatedAt: doc.updatedAt },
      { $set: { rounds: nextRounds } }
    )
    if (updated.modifiedCount === 1) {
      const fresh = await PreconTournament.findById(doc._id)
      const event = preconPublicEventFromDoc(fresh)
      if (!event) {
        return { error: 'No se pudo leer las vidas.', status: 500 }
      }
      return { event }
    }
  }
  return {
    error: 'Otra persona cambió las vidas al mismo tiempo. Inténtalo de nuevo.',
    status: 409
  }
}

export async function findPreconTournament(
  storeId: Types.ObjectId
): Promise<IPreconTournament | null> {
  await connectDB()
  return PreconTournament.findOne({ storeId })
}

export async function savePreconTournament(
  storeId: Types.ObjectId,
  draft: SavedPrecon
): Promise<IPreconTournament> {
  await connectDB()
  const write = async (upsert: boolean) => {
    const current = await PreconTournament.findOne({ storeId })
    const stored = preconTournamentResponse(current)
    const next = stored ? mergePreconAdminSave(stored, draft, stored) : draft
    return PreconTournament.findOneAndUpdate(
      { storeId },
      {
        $set: {
          names: next.names,
          rounds: next.rounds,
          settings: next.settings,
          closed: next.closed,
          tieOrder: next.tieOrder,
          dropped: next.dropped,
          droppedRound: next.droppedRound
        },
        ...(upsert ? { $setOnInsert: { storeId } } : {})
      },
      { upsert, new: true, setDefaultsOnInsert: upsert }
    )
  }
  try {
    const doc = await write(true)
    if (!doc) {
      throw new Error('No se pudo guardar el torneo.')
    }
    return doc
  } catch (error) {
    if (!isDuplicateKey(error)) throw error
    const again = await write(false)
    if (!again) throw error
    return again
  }
}
