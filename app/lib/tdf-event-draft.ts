import {
  maxRoundNumberInMatches,
  type ParseTournamentXmlResult
} from '@/lib/tournament-xml'

export type TdfEventDraft = {
  title: string
  startsAtLocal: string
  location: string
  maxParticipants: string
  roundNum: string
  formatNotes: string
  game: 'pokemon' | 'magic' | 'other_tcg'
  state: 'schedule' | 'running' | 'close'
  playerCount: number
  startDateHint: string
  missing: {
    title: boolean
    startsAt: boolean
    location: boolean
    price: boolean
    pokemonSubtype: boolean
  }
}

function pad(n: number): string {
  return String(n).padStart(2, '0')
}

function toDatetimeLocal(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

/** TOM suele exportar MM/DD/YYYY; si el primer número pasa de 12, se lee como DD/MM. */
export function parseTdfDateTime(raw: string): Date | null {
  const text = raw.trim()
  if (!text) return null

  const iso =
    /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(
      text
    )
  if (iso) {
    const date = new Date(
      Number(iso[1]),
      Number(iso[2]) - 1,
      Number(iso[3]),
      Number(iso[4] ?? 0),
      Number(iso[5] ?? 0),
      Number(iso[6] ?? 0)
    )
    return Number.isNaN(date.getTime()) ? null : date
  }

  const mdy =
    /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(
      text
    )
  if (!mdy) return null

  let month = Number(mdy[1])
  let day = Number(mdy[2])
  const year = Number(mdy[3])
  if (month > 12 && day <= 12) {
    month = Number(mdy[2])
    day = Number(mdy[1])
  }
  if (month < 1 || month > 12 || day < 1 || day > 31) return null

  const date = new Date(
    year,
    month - 1,
    day,
    Number(mdy[4] ?? 0),
    Number(mdy[5] ?? 0),
    Number(mdy[6] ?? 0)
  )
  return Number.isNaN(date.getTime()) ? null : date
}

function tdfHasClock(raw: string): boolean {
  return /\d{1,2}:\d{2}/.test(raw)
}

function locationFromMeta(parsed: ParseTournamentXmlResult): string {
  const meta = parsed.meta
  if (!meta) return ''
  return [meta.city, meta.state, meta.country]
    .map(part => part.trim())
    .filter(Boolean)
    .join(', ')
}

function gameFromMeta(parsed: ParseTournamentXmlResult): TdfEventDraft['game'] {
  const gameType = parsed.meta?.gameType.trim().toUpperCase() ?? ''
  if (gameType.includes('MAGIC')) return 'magic'
  if (
    !gameType ||
    gameType.includes('TRADING_CARD_GAME') ||
    gameType.includes('POKEMON')
  ) {
    return 'pokemon'
  }
  return 'other_tcg'
}

export function draftEventFromTdf(
  parsed: ParseTournamentXmlResult
): TdfEventDraft {
  const title = parsed.meta?.name.trim() ?? ''
  const startRaw =
    parsed.meta?.firstRoundStart.trim() || parsed.meta?.startDate.trim() || ''
  const start = parseTdfDateTime(startRaw)
  const hasClock = Boolean(start && tdfHasClock(startRaw))
  const location = locationFromMeta(parsed)
  const playerCount = parsed.players.length
  const roundNum = maxRoundNumberInMatches(parsed.matches)
  const roundTime = parsed.meta?.roundTime.trim() ?? ''

  return {
    title,
    startsAtLocal: start && hasClock ? toDatetimeLocal(start) : '',
    location,
    maxParticipants: String(Math.max(playerCount, 1)),
    roundNum: String(roundNum),
    formatNotes: roundTime ? `Ronda de ${roundTime} minutos` : '',
    game: gameFromMeta(parsed),
    state: parsed.matches.length > 0 ? 'running' : 'schedule',
    playerCount,
    startDateHint:
      start && !hasClock
        ? start.toLocaleDateString('es-CL', {
            day: 'numeric',
            month: 'long',
            year: 'numeric'
          })
        : '',
    missing: {
      title: !title,
      startsAt: !start || !hasClock,
      location: !location,
      price: true,
      pokemonSubtype: gameFromMeta(parsed) === 'pokemon'
    }
  }
}
