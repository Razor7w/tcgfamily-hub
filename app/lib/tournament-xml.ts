/**
 * Parser del XML de torneo (TRADING_CARD_GAME / modo custom).
 * Pensado para ejecutarse en el navegador (usa DOMParser).
 */

export type ParsedTournamentMeta = {
  name: string
  id: string
  city: string
  state: string
  country: string
  roundTime: string
  finalsRoundTime: string
  organizerPopId: string
  organizerName: string
  startDate: string
  /** Hora de la primera ronda (`starttime` o `pairtime`), si el TDF la trae. */
  firstRoundStart: string
  gameType: string
  mode: string
  version: string
  tournamentType: string
  tournamentStage: string
}

export type ParsedPlayer = {
  /** POP ID del jugador (atributo `userid` en el XML). */
  popId: string
  firstName: string
  lastName: string
  birthdate: string
  starter: boolean
  /** Ronda en la que se retiró (`<dropped><round>`); ausente si no drop. */
  droppedRound?: number
  creationDate: string
  lastModifiedDate: string
}

export type ParsedMatch = {
  roundNumber: number
  roundType: string
  roundStage: string
  outcome: string
  player1UserId: string
  player2UserId: string
  timestamp: string
  tableNumber: string
}

/** Fila en el standing de un pod (atributos `id` y `place` en &lt;player&gt;). */
export type ParsedStandingPlayer = {
  popId: string
  place: number
}

/** Un bloque &lt;pod&gt; dentro de &lt;standings&gt;. */
export type ParsedStandingsPod = {
  category: string
  type: string
  players: ParsedStandingPlayer[]
}

export type ParseTournamentXmlResult = {
  meta: ParsedTournamentMeta | null
  players: ParsedPlayer[]
  matches: ParsedMatch[]
  standings: ParsedStandingsPod[]
  error?: string
}

function childText(parent: Element | null | undefined, tag: string): string {
  if (!parent) return ''
  const el = parent.getElementsByTagName(tag)[0]
  return el?.textContent?.trim() ?? ''
}

function parseBoolean(s: string | undefined | null): boolean {
  return String(s).toLowerCase() === 'true'
}

/**
 * Devuelve jugadores y emparejamientos (pairings) desde el XML pegado.
 */
export function parseTournamentXml(
  xmlString: string
): ParseTournamentXmlResult {
  const trimmed = xmlString.trim()
  if (!trimmed) {
    return { meta: null, players: [], matches: [], standings: [] }
  }

  if (typeof window === 'undefined' || typeof DOMParser === 'undefined') {
    return {
      meta: null,
      players: [],
      matches: [],
      standings: [],
      error: 'DOMParser no está disponible en este entorno.'
    }
  }

  const parser = new DOMParser()
  const doc = parser.parseFromString(trimmed, 'application/xml')
  const parserErr = doc.querySelector('parsererror')
  if (parserErr) {
    return {
      meta: null,
      players: [],
      matches: [],
      standings: [],
      error: 'XML inválido o mal formado.'
    }
  }

  const root = doc.documentElement
  if (!root || root.localName !== 'tournament') {
    return {
      meta: null,
      players: [],
      matches: [],
      standings: [],
      error: 'No se encontró un elemento raíz <tournament>.'
    }
  }

  const meta: ParsedTournamentMeta = {
    name: '',
    id: '',
    city: '',
    state: '',
    country: '',
    roundTime: '',
    finalsRoundTime: '',
    organizerPopId: '',
    organizerName: '',
    startDate: '',
    firstRoundStart: '',
    gameType: root.getAttribute('gametype') ?? '',
    mode: root.getAttribute('mode') ?? '',
    version: root.getAttribute('version') ?? '',
    tournamentType: root.getAttribute('type') ?? '',
    tournamentStage: root.getAttribute('stage') ?? ''
  }

  const dataEl = root.getElementsByTagName('data')[0]
  if (dataEl) {
    meta.name = childText(dataEl, 'name')
    meta.id = childText(dataEl, 'id')
    meta.city = childText(dataEl, 'city')
    meta.state = childText(dataEl, 'state')
    meta.country = childText(dataEl, 'country')
    meta.roundTime = childText(dataEl, 'roundtime')
    meta.finalsRoundTime = childText(dataEl, 'finalsroundtime')
    meta.startDate = childText(dataEl, 'startdate')
    const org = dataEl.getElementsByTagName('organizer')[0]
    if (org) {
      meta.organizerPopId = org.getAttribute('popid') ?? ''
      meta.organizerName = org.getAttribute('name') ?? ''
    }
  }

  const players: ParsedPlayer[] = []
  const playerNodes = root.getElementsByTagName('players')[0]
  if (playerNodes) {
    const list = playerNodes.getElementsByTagName('player')
    for (let i = 0; i < list.length; i++) {
      const el = list[i]
      const popId = el.getAttribute('userid')?.trim() ?? ''
      if (!popId) continue
      const droppedEl = el.getElementsByTagName('dropped')[0]
      const droppedRoundRaw = droppedEl
        ? parseInt(childText(droppedEl, 'round'), 10)
        : NaN
      const droppedRound =
        Number.isFinite(droppedRoundRaw) && droppedRoundRaw > 0
          ? droppedRoundRaw
          : undefined

      players.push({
        popId,
        firstName: childText(el, 'firstname'),
        lastName: childText(el, 'lastname'),
        birthdate: childText(el, 'birthdate'),
        starter: parseBoolean(childText(el, 'starter')),
        droppedRound,
        creationDate: childText(el, 'creationdate'),
        lastModifiedDate: childText(el, 'lastmodifieddate')
      })
    }
  }

  const matches: ParsedMatch[] = []
  const roundNodes = root.getElementsByTagName('round')
  for (let r = 0; r < roundNodes.length; r++) {
    const roundEl = roundNodes[r]
    const roundNumber = parseInt(roundEl.getAttribute('number') ?? '0', 10) || 0
    const roundType = roundEl.getAttribute('type') ?? ''
    const roundStage = roundEl.getAttribute('stage') ?? ''
    const roundStart =
      childText(roundEl, 'starttime') || childText(roundEl, 'pairtime')
    if (
      roundStart &&
      (!meta.firstRoundStart || roundNumber === 1 || roundNumber === 0)
    ) {
      meta.firstRoundStart = roundStart
    }
    const matchNodes = roundEl.getElementsByTagName('match')
    for (let m = 0; m < matchNodes.length; m++) {
      const matchEl = matchNodes[m]
      const p1 = matchEl.getElementsByTagName('player1')[0]
      const p2 = matchEl.getElementsByTagName('player2')[0]
      let uid1 = p1?.getAttribute('userid')?.trim() ?? ''
      const uid2 = p2?.getAttribute('userid')?.trim() ?? ''
      if (!uid1 && !uid2) {
        const lone = matchEl.getElementsByTagName('player')[0]
        const u = lone?.getAttribute('userid')?.trim() ?? ''
        if (u) uid1 = u
      }
      matches.push({
        roundNumber,
        roundType,
        roundStage,
        outcome: matchEl.getAttribute('outcome') ?? '',
        player1UserId: uid1,
        player2UserId: uid2,
        timestamp: childText(matchEl, 'timestamp'),
        tableNumber: childText(matchEl, 'tablenumber')
      })
    }
  }

  const standings: ParsedStandingsPod[] = []
  const standingsEl = root.getElementsByTagName('standings')[0]
  if (standingsEl) {
    const podNodes = standingsEl.getElementsByTagName('pod')
    for (let i = 0; i < podNodes.length; i++) {
      const podEl = podNodes[i]
      const category = podEl.getAttribute('category') ?? ''
      const type = podEl.getAttribute('type') ?? ''
      const standingPlayers: ParsedStandingPlayer[] = []
      const stPlayerNodes = podEl.getElementsByTagName('player')
      for (let j = 0; j < stPlayerNodes.length; j++) {
        const pl = stPlayerNodes[j]
        const popId = pl.getAttribute('id')?.trim() ?? ''
        if (!popId) continue
        const place = parseInt(pl.getAttribute('place') ?? '0', 10) || 0
        standingPlayers.push({ popId, place })
      }
      standingPlayers.sort((a, b) => a.place - b.place)
      standings.push({ category, type, players: standingPlayers })
    }
  }

  return { meta, players, matches, standings }
}

/** Partidas del TDF omitiendo rondas excluidas (p. ej. ronda 5 que la tienda no juega). */
export function filterMatchesExcludingRounds(
  matches: ParsedMatch[],
  excludedRoundNums: ReadonlySet<number>
): ParsedMatch[] {
  if (excludedRoundNums.size === 0) return matches
  return matches.filter(m => !excludedRoundNums.has(m.roundNumber))
}

export function maxRoundNumberInMatches(matches: ParsedMatch[]): number {
  let max = 0
  for (const m of matches) {
    if (Number.isFinite(m.roundNumber)) max = Math.max(max, m.roundNumber)
  }
  return max
}

/** Agrupa partidas por número de ronda (orden ascendente). */
export function groupMatchesByRound(
  matches: ParsedMatch[]
): Map<number, ParsedMatch[]> {
  const map = new Map<number, ParsedMatch[]>()
  for (const m of matches) {
    const list = map.get(m.roundNumber) ?? []
    list.push(m)
    map.set(m.roundNumber, list)
  }
  return new Map([...map.entries()].sort((a, b) => a[0] - b[0]))
}

/** True si el XML trae al menos un jugador en algún pod de &lt;standings&gt;. */
export function tdfStandingsHasPlayers(
  standings: ParsedStandingsPod[]
): boolean {
  return standings.some(pod => pod.players.some(p => p.popId.trim().length > 0))
}

/** Payload de clasificación por categoría (0 Júnior, 1 Sénior, 2 Máster). */
export type TournamentStandingsCategoryPayload = {
  categoryIndex: number
  finished: { popId: string; place: number }[]
  dnf: { popId: string }[]
}

/**
 * Junta los &lt;pod&gt; de &lt;standings&gt; en tres categorías (finished vs DNF).
 * `type="dnf"` en el TDF = did not finish.
 */
export function foldStandingsByCategory(
  standings: ParsedStandingsPod[]
): TournamentStandingsCategoryPayload[] {
  const agg = new Map<
    number,
    { finished: ParsedStandingPlayer[]; dnf: Set<string> }
  >()
  for (const c of [0, 1, 2]) {
    agg.set(c, { finished: [], dnf: new Set() })
  }
  for (const pod of standings) {
    const ci = parseInt(pod.category, 10)
    if (ci !== 0 && ci !== 1 && ci !== 2) continue
    const slot = agg.get(ci)!
    const t = pod.type.toLowerCase()
    if (t === 'dnf') {
      for (const pl of pod.players) {
        if (pl.popId.trim()) slot.dnf.add(pl.popId.trim())
      }
    } else {
      slot.finished.push(...pod.players)
    }
  }
  const out: TournamentStandingsCategoryPayload[] = []
  for (const c of [0, 1, 2]) {
    const slot = agg.get(c)!
    slot.finished.sort((a, b) => a.place - b.place)
    out.push({
      categoryIndex: c,
      finished: slot.finished.map(p => ({
        popId: p.popId.trim(),
        place: p.place
      })),
      dnf: [...slot.dnf].map(popId => ({ popId }))
    })
  }
  return out
}

/** Mapa POP ID → nombre para mostrar en pairings. */
export function buildPlayerNameLookup(
  players: ParsedPlayer[]
): Map<string, string> {
  const map = new Map<string, string>()
  for (const p of players) {
    const full = [p.firstName, p.lastName].filter(Boolean).join(' ').trim()
    map.set(p.popId, full || p.popId)
  }
  return map
}

export type MatchRecord = {
  wins: number
  losses: number
  ties: number
}

/**
 * Acumula victorias / derrotas / empates por POP a partir de `outcome` en cada partida.
 * - `1` → gana jugador 1, `2` → gana jugador 2, `3` → empate (ambos), bye (un solo jugador) → victoria para ese jugador.
 */
export function buildMatchRecordsFromMatches(
  matches: ParsedMatch[]
): Map<string, MatchRecord> {
  const map = new Map<string, MatchRecord>()
  const bump = (id: string) => {
    if (!id) return
    let r = map.get(id)
    if (!r) {
      r = { wins: 0, losses: 0, ties: 0 }
      map.set(id, r)
    }
    return r
  }

  for (const m of matches) {
    const o = m.outcome.trim()
    const u1 = m.player1UserId.trim()
    const u2 = m.player2UserId.trim()
    if (u1 && !u2) {
      const rec = bump(u1)
      if (rec) rec.wins++
      continue
    }
    if (!u1 || !u2) continue

    if (o === '1') {
      bump(u1)!.wins++
      bump(u2)!.losses++
    } else if (o === '2') {
      bump(u2)!.wins++
      bump(u1)!.losses++
    } else if (o === '3') {
      bump(u1)!.ties++
      bump(u2)!.ties++
    }
  }

  return map
}

/**
 * Mismo criterio que {@link buildMatchRecordsFromMatches}, pero solo con partidas
 * cuyo `roundNumber` es &lt;= `maxRoundNumberInclusive`. Con rondas 1-based y `maxRoundNumberInclusive === 0`,
 * no entra ninguna partida → mapa vacío (todo 0-0-0).
 */
export function buildMatchRecordsThroughRound(
  matches: ParsedMatch[],
  maxRoundNumberInclusive: number
): Map<string, MatchRecord> {
  const filtered = matches.filter(m => m.roundNumber <= maxRoundNumberInclusive)
  return buildMatchRecordsFromMatches(filtered)
}

/**
 * Récord W/L/T al publicar la ronda `roundNum`: acumulado **hasta el final de la ronda `roundNum - 1`**
 * (p. ej. ronda 1 → 0-0-0 para todos; ronda 2 → solo resultados ya jugados en ronda 1).
 */
export function buildParticipantRecordsForSyncRound(
  matches: ParsedMatch[],
  players: ParsedPlayer[],
  roundNum: number
): { popId: string; wins: number; losses: number; ties: number }[] {
  const prefix = buildMatchRecordsThroughRound(
    matches,
    Math.max(0, roundNum - 1)
  )
  return players.map(p => {
    const r = prefix.get(p.popId)
    return {
      popId: p.popId,
      wins: r?.wins ?? 0,
      losses: r?.losses ?? 0,
      ties: r?.ties ?? 0
    }
  })
}

export function formatMatchRecordWlt(r: MatchRecord | undefined): string {
  if (!r) return '0-0-0'
  return `${r.wins}-${r.losses}-${r.ties}`
}

export type MatchRecordsBeforeRow = {
  p1: MatchRecord
  p2: MatchRecord
}

/**
 * Para cada partida, récord W/L/T de cada jugador **antes** de aplicar esa partida,
 * procesando en orden de `roundNumber` (y orden de aparición en el XML dentro de la misma ronda).
 */
export function buildRecordsBeforeEachMatch(
  matches: ParsedMatch[]
): (MatchRecordsBeforeRow | undefined)[] {
  const n = matches.length
  const snapshots: (MatchRecordsBeforeRow | undefined)[] = new Array(n)
  const running = new Map<string, MatchRecord>()
  const getM = (id: string): MatchRecord => {
    let r = running.get(id)
    if (!r) {
      r = { wins: 0, losses: 0, ties: 0 }
      running.set(id, r)
    }
    return r
  }
  const cloneR = (r: MatchRecord): MatchRecord => ({
    wins: r.wins,
    losses: r.losses,
    ties: r.ties
  })

  const indices = matches
    .map((_, i) => i)
    .sort((a, b) => {
      const ra = matches[a].roundNumber
      const rb = matches[b].roundNumber
      if (ra !== rb) return ra - rb
      return a - b
    })

  for (const idx of indices) {
    const m = matches[idx]
    const u1 = m.player1UserId.trim()
    const u2 = m.player2UserId.trim()
    const o = m.outcome.trim()

    if (u1) {
      snapshots[idx] = {
        p1: cloneR(getM(u1)),
        p2: u2 ? cloneR(getM(u2)) : { wins: 0, losses: 0, ties: 0 }
      }
    }

    if (u1 && !u2) {
      getM(u1).wins++
      continue
    }
    if (!u1 || !u2) continue

    if (o === '1') {
      getM(u1).wins++
      getM(u2).losses++
    } else if (o === '2') {
      getM(u2).wins++
      getM(u1).losses++
    } else if (o === '3') {
      getM(u1).ties++
      getM(u2).ties++
    }
  }

  return snapshots
}

/** POP IDs con `<dropped>` en el TDF (retirados antes de terminar el torneo). */
export function droppedPopIdsFromPlayers(
  players: ParsedPlayer[]
): ReadonlySet<string> {
  const out = new Set<string>()
  for (const p of players) {
    if (p.droppedRound != null && p.droppedRound > 0) {
      const pop = p.popId.trim()
      if (pop) out.add(pop)
    }
  }
  return out
}
