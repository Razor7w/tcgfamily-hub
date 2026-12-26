import {
  PRECON_DEFAULT_SETTINGS,
  PRECON_MAX_PLAYERS,
  PRECON_COMMANDER_DAMAGE_MAX,
  PRECON_LIFE_MAX,
  PRECON_LIFE_MIN,
  PRECON_STARTING_LIFE,
  emptyPreconCommanderDamage,
  emptyPreconResults,
  normalizePreconSettings,
  preconTieOrder,
  readPreconTableResult,
  type PreconRound,
  type PreconSettings,
  type PreconTableResult
} from '@/lib/precon-pairing'

export type SavedPrecon = {
  names: string[]
  rounds: PreconRound[]
  settings: PreconSettings
  closed: boolean
  tieOrder: number[]
  dropped: boolean[]
  droppedRound: Array<number | null>
}

export type SavedPreconResponse = SavedPrecon & {
  updatedAt: number | null
}

export type PreconPublicSeat = {
  name: string
  points: number
  life: number
  commanderDamage: number[]
  dropped: boolean
}

export type PreconPublicTable = {
  tableIndex: number
  seats: PreconPublicSeat[]
  finished: boolean
}

export type PreconPublicEvent = {
  round: number
  closed: boolean
  tables: PreconPublicTable[]
  updatedAt: number | null
}

const NAME_MAX = 40

export function emptyPreconNames(count: number): string[] {
  return Array.from({ length: count }, () => '')
}

export function resizePreconNames(
  names: readonly string[],
  count: number
): string[] {
  return [
    ...names.slice(0, count),
    ...emptyPreconNames(Math.max(0, count - names.length))
  ]
}

export function blankPreconTournament(): SavedPrecon {
  return {
    names: emptyPreconNames(PRECON_DEFAULT_SETTINGS.players),
    rounds: [],
    settings: PRECON_DEFAULT_SETTINGS,
    closed: false,
    tieOrder: preconTieOrder(PRECON_DEFAULT_SETTINGS.players),
    dropped: Array.from(
      { length: PRECON_DEFAULT_SETTINGS.players },
      () => false
    ),
    droppedRound: Array.from(
      { length: PRECON_DEFAULT_SETTINGS.players },
      () => null
    )
  }
}

export function preconTournamentHasContent(draft: SavedPrecon): boolean {
  return (
    draft.rounds.length > 0 ||
    draft.closed ||
    draft.names.some(name => name.trim().length > 0) ||
    draft.dropped.some(flag => flag)
  )
}

function readTieOrder(value: unknown, count: number): number[] {
  if (!Array.isArray(value) || value.length !== count) {
    return preconTieOrder(count)
  }
  const seen = new Set<number>()
  for (const entry of value) {
    if (
      typeof entry !== 'number' ||
      !Number.isInteger(entry) ||
      entry < 0 ||
      entry >= count ||
      seen.has(entry)
    ) {
      return preconTieOrder(count)
    }
    seen.add(entry)
  }
  return value
}

function isSeatTable(value: unknown, playerCount: number): value is number[][] {
  if (!Array.isArray(value) || value.length === 0) return false
  const seen = new Set<number>()
  for (const table of value) {
    if (!Array.isArray(table) || (table.length !== 3 && table.length !== 4)) {
      return false
    }
    for (const seat of table) {
      if (typeof seat !== 'number' || seat < 0 || seat >= playerCount) {
        return false
      }
      if (seen.has(seat)) return false
      seen.add(seat)
    }
  }
  return seen.size > 0
}

function readDropped(value: unknown, count: number): boolean[] {
  if (!Array.isArray(value) || value.length !== count) {
    return Array.from({ length: count }, () => false)
  }
  return value.map(flag => flag === true)
}

function readDroppedRound(
  value: unknown,
  dropped: readonly boolean[],
  count: number
): Array<number | null> {
  if (!Array.isArray(value) || value.length !== count) {
    return dropped.map(flag => (flag ? 0 : null))
  }
  return value.map((entry, index) => {
    if (dropped[index] !== true) return null
    if (typeof entry !== 'number' || !Number.isInteger(entry) || entry < 0) {
      return 0
    }
    return entry
  })
}

function parseResults(
  value: unknown,
  tables: readonly (readonly number[])[]
): PreconTableResult[] {
  const blank = emptyPreconResults(
    PRECON_DEFAULT_SETTINGS,
    tables.map(table => table.length)
  )
  if (!Array.isArray(value) || value.length !== tables.length) return blank
  const results = value.map(readPreconTableResult)
  if (
    results.some(
      (result, index) =>
        result === null || result.points.length !== tables[index]?.length
    )
  ) {
    return blank
  }
  return results.filter(
    (result): result is PreconTableResult => result !== null
  )
}

function parseRound(
  value: unknown,
  settings: PreconSettings
): PreconRound | null {
  if (!value || typeof value !== 'object') return null
  const record = value as { tables?: unknown; results?: unknown }
  if (!isSeatTable(record.tables, settings.players)) return null
  return {
    tables: record.tables,
    results: parseResults(record.results, record.tables)
  }
}

function cleanName(value: unknown): string {
  if (typeof value !== 'string') return ''
  return value.slice(0, NAME_MAX)
}

export function parsePreconTournament(value: unknown): SavedPrecon {
  const blank = blankPreconTournament()
  if (!value || typeof value !== 'object') return blank
  const parsed = value as Partial<SavedPrecon> & {
    tables?: unknown
    results?: unknown
  }
  const normalized = normalizePreconSettings(parsed.settings)
  if (!Array.isArray(parsed.names)) {
    return {
      ...blank,
      settings: normalized,
      closed: false,
      tieOrder: readTieOrder(parsed.tieOrder, normalized.players),
      dropped: readDropped(parsed.dropped, normalized.players),
      droppedRound: readDroppedRound(
        parsed.droppedRound,
        readDropped(parsed.dropped, normalized.players),
        normalized.players
      )
    }
  }
  const rawNames = parsed.names
    .slice(0, PRECON_MAX_PLAYERS)
    .map(name => cleanName(name))
  const roster = Math.min(
    PRECON_MAX_PLAYERS,
    Math.max(rawNames.length, normalized.players)
  )
  const dropped = readDropped(parsed.dropped, roster)
  const droppedRound = readDroppedRound(parsed.droppedRound, dropped, roster)
  const active = dropped.filter(flag => flag !== true).length
  const seats = normalized.threes * 3 + normalized.fours * 4
  const settings =
    seats === active || roster > seats
      ? { ...normalized, players: roster }
      : normalized
  const names = resizePreconNames(rawNames, settings.players)
  const tableDropped =
    settings.players === roster
      ? dropped
      : readDropped(undefined, settings.players)
  const tableDroppedRound =
    settings.players === roster
      ? droppedRound
      : readDroppedRound(undefined, tableDropped, settings.players)
  const rounds = Array.isArray(parsed.rounds)
    ? parsed.rounds
        .map(round => parseRound(round, settings))
        .filter((round): round is PreconRound => round !== null)
        .slice(0, settings.rounds)
    : []
  if (rounds.length === 0) {
    const legacy = parseRound(
      { tables: parsed.tables, results: parsed.results },
      settings
    )
    return {
      names,
      rounds: legacy ? [legacy] : [],
      settings,
      closed: false,
      tieOrder: readTieOrder(parsed.tieOrder, settings.players),
      dropped: tableDropped,
      droppedRound: tableDroppedRound
    }
  }
  return {
    names,
    rounds,
    settings,
    closed: parsed.closed === true && rounds.length >= 2,
    tieOrder: readTieOrder(parsed.tieOrder, settings.players),
    dropped: tableDropped,
    droppedRound: tableDroppedRound
  }
}

export function parsePreconSaved(raw: string | null): SavedPrecon {
  if (!raw) return blankPreconTournament()
  try {
    return parsePreconTournament(JSON.parse(raw) as unknown)
  } catch {
    return blankPreconTournament()
  }
}

export function preconPublicEvent(
  draft: SavedPrecon,
  updatedAt: number | null
): PreconPublicEvent | null {
  const round = draft.rounds[draft.rounds.length - 1]
  if (!round) return null
  return {
    round: draft.rounds.length,
    closed: draft.closed,
    updatedAt,
    tables: round.tables.map((seats, tableIndex) => {
      const result = round.results[tableIndex]
      return {
        tableIndex,
        finished: result?.finished === true,
        seats: seats.map((playerIndex, seat) => ({
          name: draft.names[playerIndex]?.trim() || 'Sin nombre',
          points: result?.points[seat] ?? 0,
          life: result?.lives[seat] ?? PRECON_STARTING_LIFE,
          commanderDamage:
            result?.commanderDamage[seat] ??
            emptyPreconCommanderDamage(seats.length)[seat] ??
            [],
          dropped: draft.dropped[playerIndex] === true
        }))
      }
    })
  }
}

export function readPreconReportPoints(
  value: unknown,
  seats: number
): number[] | null {
  if (!Array.isArray(value) || value.length !== seats) return null
  const points: number[] = []
  for (const entry of value) {
    const parsed = typeof entry === 'number' ? entry : Number(entry)
    if (!Number.isInteger(parsed) || parsed < 0) return null
    points.push(parsed)
  }
  return points
}

export function readPreconReportLives(
  value: unknown,
  seats: number
): number[] | null {
  if (!Array.isArray(value) || value.length !== seats) return null
  const lives: number[] = []
  for (const entry of value) {
    const parsed = typeof entry === 'number' ? entry : Number(entry)
    if (
      !Number.isInteger(parsed) ||
      parsed < PRECON_LIFE_MIN ||
      parsed > PRECON_LIFE_MAX
    ) {
      return null
    }
    lives.push(parsed)
  }
  return lives
}

export function readPreconReportCommanderDamage(
  value: unknown,
  seats: number
): number[][] | null {
  if (!Array.isArray(value) || value.length !== seats) return null
  const damage: number[][] = []
  for (const row of value) {
    if (!Array.isArray(row) || row.length !== seats) return null
    const next: number[] = []
    for (const entry of row) {
      const parsed = typeof entry === 'number' ? entry : Number(entry)
      if (
        !Number.isInteger(parsed) ||
        parsed < 0 ||
        parsed > PRECON_COMMANDER_DAMAGE_MAX
      ) {
        return null
      }
      next.push(parsed)
    }
    damage.push(next)
  }
  return damage
}

export function copyPreconLives(
  local: SavedPrecon,
  server: SavedPrecon
): SavedPrecon {
  if (local.rounds.length !== server.rounds.length) return local
  return {
    ...local,
    rounds: local.rounds.map((round, roundIndex) => {
      const serverRound = server.rounds[roundIndex]
      if (!serverRound || serverRound.results.length !== round.results.length) {
        return round
      }
      return {
        ...round,
        results: round.results.map((result, tableIndex) => {
          const serverResult = serverRound.results[tableIndex]
          if (
            !serverResult ||
            serverResult.lives.length !== result.lives.length
          ) {
            return result
          }
          return {
            ...result,
            lives: serverResult.lives,
            commanderDamage: serverResult.commanderDamage
          }
        })
      }
    })
  }
}

export function activePreconPlayerIndexes(
  dropped: readonly boolean[],
  count: number
): number[] {
  return Array.from({ length: count }, (_, index) => index).filter(
    index => dropped[index] !== true
  )
}
