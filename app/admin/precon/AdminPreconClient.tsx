'use client'

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore
} from 'react'
import CasinoOutlined from '@mui/icons-material/CasinoOutlined'
import SettingsOutlined from '@mui/icons-material/SettingsOutlined'
import ContentCopy from '@mui/icons-material/ContentCopy'
import RestartAlt from '@mui/icons-material/RestartAlt'
import WhatsApp from '@mui/icons-material/WhatsApp'
import Alert from '@mui/material/Alert'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Container from '@mui/material/Container'
import Dialog from '@mui/material/Dialog'
import DialogActions from '@mui/material/DialogActions'
import DialogContent from '@mui/material/DialogContent'
import DialogContentText from '@mui/material/DialogContentText'
import DialogTitle from '@mui/material/DialogTitle'
import Paper from '@mui/material/Paper'
import Stack from '@mui/material/Stack'
import Switch from '@mui/material/Switch'
import Tab from '@mui/material/Tab'
import Tabs from '@mui/material/Tabs'
import TextField from '@mui/material/TextField'
import ToggleButton from '@mui/material/ToggleButton'
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup'
import Typography from '@mui/material/Typography'
import { alpha } from '@mui/material/styles'
import { AdminStorePageHeading } from '@/components/admin/AdminStorePageHeading'
import PreconRaffle from '@/admin/precon/PreconRaffle'
import PreconRoundTimer from '@/admin/precon/PreconRoundTimer'
import {
  PRECON_DEFAULT_SETTINGS,
  PRECON_MAX_PLAYERS,
  emptyPreconResults,
  normalizePreconSettings,
  pairPreconFirstRound,
  pairPreconNextRound,
  preconSeatPlanError,
  preconSettingsError,
  preconLayoutLabelFromSizes,
  preconSettingsSizes,
  preconStandings,
  preconTableSizes,
  preconTableWinners,
  preconTieOrder,
  preconUsesSixteenPods,
  withPreconFinished,
  withPreconPoints,
  type PreconTableResult
} from '@/lib/precon-pairing'
import {
  activePreconPlayerIndexes,
  emptyPreconNames,
  copyPreconLives,
  parsePreconSaved,
  parsePreconTournament,
  preconTournamentHasContent,
  resizePreconNames,
  type SavedPrecon
} from '@/lib/precon-tournament'

const STORAGE_KEY = 'tcgfamily-hub:precon-round1'

type TableFilter = 'all' | 'open' | 'done'

function tableMatches(finished: boolean, filter: TableFilter): boolean {
  if (filter === 'open') return !finished
  if (filter === 'done') return finished
  return true
}

const SAMPLE_NAMES = [
  'Ana',
  'Bruno',
  'Carla',
  'Diego',
  'Elena',
  'Felipe',
  'Gloria',
  'Hugo',
  'Irene',
  'Jorge',
  'Karen',
  'Luis',
  'Marta',
  'Nico',
  'Olga',
  'Pablo'
]

function formatWinRate(rate: number): string {
  return `${(rate * 100).toLocaleString('es-CL', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1
  })}%`
}

function sampleNames(count: number): string[] {
  return Array.from(
    { length: count },
    (_, index) => SAMPLE_NAMES[index] ?? `Jugador ${index + 1}`
  )
}

const listeners = new Set<() => void>()
let cachedRaw: string | null = null
let cacheReady = false

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function readRaw(): string | null {
  if (!cacheReady) {
    cacheReady = true
    try {
      cachedRaw = localStorage.getItem(STORAGE_KEY)
    } catch {
      cachedRaw = null
    }
  }
  return cachedRaw
}

function readServerRaw(): string | null {
  return null
}

function writeDraft(next: SavedPrecon) {
  cachedRaw = JSON.stringify(next)
  try {
    localStorage.setItem(STORAGE_KEY, cachedRaw)
  } catch {
    // Sigue en memoria si el navegador bloquea el almacenamiento.
  }
  for (const listener of listeners) listener()
}

export default function AdminPreconClient() {
  const raw = useSyncExternalStore(subscribe, readRaw, readServerRaw)
  const draft = useMemo(() => parsePreconSaved(raw), [raw])
  const { names, rounds, settings, closed, tieOrder, dropped, droppedRound } =
    draft
  const activePlayers = useMemo(
    () => activePreconPlayerIndexes(dropped, settings.players),
    [dropped, settings.players]
  )
  const seatedPlayers = settings.threes * 3 + settings.fours * 4
  const layoutStale = seatedPlayers !== activePlayers.length
  const droppedThisRound = useMemo(
    () =>
      droppedRound
        .map((round, index) => ({ round, index }))
        .filter(entry => entry.round === rounds.length)
        .map(
          entry => names[entry.index]?.trim() || `Jugador ${entry.index + 1}`
        ),
    [droppedRound, names, rounds.length]
  )
  const activeRound = rounds[rounds.length - 1] ?? null
  const results = activeRound?.results ?? null
  const roundNumber = rounds.length
  const [error, setError] = useState<string | null>(null)
  const [tabOverride, setTabOverride] = useState<number | null>(null)
  const [tableFilter, setTableFilter] = useState<TableFilter>('all')
  const [reportView, setReportView] = useState(false)
  const [copied, setCopied] = useState(false)
  const [reshuffleOpen, setReshuffleOpen] = useState(false)
  const [configOpen, setConfigOpen] = useState(false)
  const [configDraft, setConfigDraft] = useState({
    threes: String(PRECON_DEFAULT_SETTINGS.threes),
    fours: String(PRECON_DEFAULT_SETTINGS.fours),
    rounds: String(PRECON_DEFAULT_SETTINGS.rounds)
  })
  const [configError, setConfigError] = useState<string | null>(null)
  const [dropIndex, setDropIndex] = useState<number | null>(null)
  const [layoutOpen, setLayoutOpen] = useState(false)
  const [pendingLaunch, setPendingLaunch] = useState<'first' | 'next' | null>(
    null
  )
  const [dropThrees, setDropThrees] = useState('0')
  const [dropFours, setDropFours] = useState('0')
  const [dropError, setDropError] = useState<string | null>(null)
  const [saveState, setSaveState] = useState<
    'idle' | 'saving' | 'saved' | 'error'
  >('idle')
  const hydrated = useRef(false)
  const dirty = useRef(false)
  const editedBeforeHydrate = useRef(false)
  const saveSeq = useRef(0)
  const saveTimer = useRef<number | null>(null)
  const lastServerDraft = useRef<SavedPrecon | null>(null)
  const requestedTab = tabOverride ?? (rounds.length > 0 ? rounds.length : 0)
  const tab =
    rounds.length === 0 ? 0 : Math.min(Math.max(requestedTab, 0), rounds.length)
  const viewedRound = tab > 0 ? (rounds[tab - 1] ?? null) : null
  const viewedTables = viewedRound?.tables ?? null
  const viewedResults = viewedRound?.results ?? null
  const editingRound = tab > 0 && tab === rounds.length
  const tournamentStarted = rounds.length > 0
  const hasScores = rounds.some(round =>
    round.results.some(
      result => result.finished || result.points.some(point => point > 0)
    )
  )
  const allFinished = Boolean(
    results && results.length > 0 && results.every(result => result.finished)
  )
  const canLaunchNext = allFinished && roundNumber < settings.rounds && !closed
  const canClose = !closed && roundNumber >= 2 && allFinished
  const sixteenPods = preconUsesSixteenPods(
    activePlayers.length,
    preconSettingsSizes(settings)
  )
  const viewedFinished = Boolean(
    viewedResults &&
    viewedResults.length > 0 &&
    viewedResults.every(result => result.finished)
  )
  const tablePrizes = useMemo(
    () =>
      sixteenPods && tab >= 2 && viewedFinished && viewedRound
        ? preconTableWinners(viewedRound, names)
        : [],
    [names, sixteenPods, tab, viewedFinished, viewedRound]
  )

  const setDraft = (
    next: Omit<SavedPrecon, 'tieOrder' | 'dropped' | 'droppedRound'> & {
      tieOrder?: number[]
      dropped?: boolean[]
      droppedRound?: Array<number | null>
    }
  ) => {
    const count = next.settings.players
    const incoming = next.tieOrder
    const tieOrder =
      incoming && incoming.length === count
        ? incoming
        : draft.tieOrder.length === count
          ? draft.tieOrder
          : preconTieOrder(count)
    const droppedNext =
      next.dropped && next.dropped.length === count
        ? next.dropped
        : draft.dropped.length === count
          ? draft.dropped
          : Array.from({ length: count }, () => false)
    const droppedRoundNext =
      next.droppedRound && next.droppedRound.length === count
        ? next.droppedRound
        : draft.droppedRound.length === count
          ? draft.droppedRound
          : droppedNext.map(flag => (flag ? 0 : null))
    const saved = {
      ...next,
      tieOrder,
      dropped: droppedNext,
      droppedRound: droppedRoundNext
    }
    writeDraft(saved)
    if (!hydrated.current) editedBeforeHydrate.current = true
    persistTournament(saved)
  }

  const persistTournament = (next: SavedPrecon) => {
    if (!hydrated.current) return
    dirty.current = true
    setSaveState('saving')
    if (saveTimer.current) window.clearTimeout(saveTimer.current)
    saveTimer.current = window.setTimeout(() => {
      const seq = ++saveSeq.current
      void fetch('/api/admin/precon/tournament', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...next,
          previous: lastServerDraft.current
        })
      })
        .then(async response => {
          if (seq !== saveSeq.current) return
          const data = (await response.json()) as {
            tournament?: unknown
          }
          if (!response.ok) {
            setSaveState('error')
            return
          }
          if (data.tournament) {
            const saved = parsePreconTournament(data.tournament)
            lastServerDraft.current = saved
            writeDraft(saved)
          } else {
            lastServerDraft.current = next
          }
          dirty.current = false
          setSaveState('saved')
        })
        .catch(() => {
          if (seq === saveSeq.current) setSaveState('error')
        })
    }, 400)
  }

  useEffect(() => {
    let stored: unknown
    try {
      stored = raw
        ? (JSON.parse(raw) as { tieOrder?: unknown }).tieOrder
        : undefined
    } catch {
      stored = undefined
    }
    if (JSON.stringify(stored) === JSON.stringify(tieOrder)) return
    writeDraft(draft)
    persistTournament(draft)
  }, [draft, raw, tieOrder])

  useEffect(() => {
    let cancelled = false
    const load = async (force: boolean) => {
      try {
        const response = await fetch('/api/admin/precon/tournament', {
          cache: 'no-store'
        })
        const data = (await response.json()) as {
          tournament?: unknown
          error?: string
        }
        if (cancelled) return
        if (!response.ok) {
          setError(data.error ?? 'No se pudo cargar el torneo guardado.')
          return
        }
        if (!force && dirty.current) {
          if (data.tournament) {
            const saved = parsePreconTournament(data.tournament)
            writeDraft(copyPreconLives(parsePreconSaved(readRaw()), saved))
          }
          return
        }
        if (data.tournament && !editedBeforeHydrate.current) {
          const saved = parsePreconTournament(data.tournament)
          lastServerDraft.current = saved
          writeDraft(saved)
          setSaveState('saved')
          return
        }
        const local = parsePreconSaved(readRaw())
        if (!preconTournamentHasContent(local)) {
          if (data.tournament) {
            const saved = parsePreconTournament(data.tournament)
            lastServerDraft.current = saved
            writeDraft(saved)
            setSaveState('saved')
          }
          return
        }
        const upload = await fetch('/api/admin/precon/tournament', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(local)
        })
        if (cancelled) return
        if (!upload.ok) {
          setSaveState('error')
          return
        }
        const uploaded = (await upload.json()) as { tournament?: unknown }
        if (uploaded.tournament) {
          lastServerDraft.current = parsePreconTournament(uploaded.tournament)
        }
        dirty.current = false
        setSaveState('saved')
      } catch {
        if (!cancelled) {
          setError('No se pudo cargar el torneo guardado.')
        }
      } finally {
        if (!cancelled) hydrated.current = true
      }
    }
    void load(true)
    const poll = window.setInterval(() => {
      void load(false)
    }, 4000)
    const onVisible = () => {
      if (document.visibilityState === 'visible') void load(false)
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      cancelled = true
      window.clearInterval(poll)
      document.removeEventListener('visibilitychange', onVisible)
      if (saveTimer.current) window.clearTimeout(saveTimer.current)
    }
  }, [])

  const trimmed = useMemo(() => names.map(name => name.trim()), [names])
  const ready = activePlayers.every(index => (trimmed[index] ?? '').length > 0)
  const duplicateNames = useMemo(() => {
    const counts = new Map<string, number>()
    for (const index of activePlayers) {
      const name = trimmed[index] ?? ''
      if (!name) continue
      const key = name.toLocaleLowerCase('es')
      counts.set(key, (counts.get(key) ?? 0) + 1)
    }
    return [...counts.entries()]
      .filter(([, count]) => count > 1)
      .map(([name]) => name)
  }, [activePlayers, trimmed])

  const commitRound = (settingsNext = settings) => {
    const sizes = preconSettingsSizes(settingsNext)
    try {
      setDraft({
        names,
        settings: settingsNext,
        closed: false,
        rounds: [
          {
            tables: pairPreconFirstRound(
              names,
              settingsNext,
              sizes,
              activePlayers
            ),
            results: emptyPreconResults(settingsNext, sizes)
          }
        ]
      })
      setError(null)
      setReportView(false)
      setTabOverride(1)
      setReshuffleOpen(false)
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : 'No se pudo asignar la primera ronda.'
      )
      setReshuffleOpen(false)
    }
  }

  const openLayoutForLaunch = (kind: 'first' | 'next') => {
    const remaining = activePlayers.length
    const sizes = preconTableSizes(remaining)
    setPendingLaunch(kind)
    setDropThrees(String(sizes.filter(seats => seats === 3).length))
    setDropFours(String(sizes.filter(seats => seats === 4).length))
    setDropError(
      sizes.length === 0
        ? `Con ${remaining} jugadores no se pueden armar mesas de 3 y de 4.`
        : null
    )
    setLayoutOpen(true)
  }

  const assignRound = () => {
    if (hasScores) {
      setReshuffleOpen(true)
      return
    }
    if (layoutStale || droppedThisRound.length > 0) {
      openLayoutForLaunch('first')
      return
    }
    commitRound()
  }

  const fillSampleNames = () => {
    setDraft({
      names: sampleNames(settings.players),
      rounds,
      settings,
      closed
    })
    setError(null)
  }

  const clearAll = () => {
    const sizes = preconTableSizes(settings.players)
    const settingsNext = {
      ...settings,
      threes: sizes.filter(seats => seats === 3).length,
      fours: sizes.filter(seats => seats === 4).length
    }
    setDraft({
      names: emptyPreconNames(settings.players),
      rounds: [],
      settings: settingsNext,
      closed: false,
      tieOrder: preconTieOrder(settings.players),
      dropped: Array.from({ length: settings.players }, () => false),
      droppedRound: Array.from({ length: settings.players }, () => null)
    })
    setError(null)
    setTabOverride(0)
  }

  const openConfig = () => {
    setConfigDraft({
      threes: String(settings.threes),
      fours: String(settings.fours),
      rounds: String(settings.rounds)
    })
    setConfigError(null)
    setConfigOpen(true)
  }

  const saveConfig = () => {
    if (tournamentStarted) return
    const next = {
      threes: Number(configDraft.threes),
      fours: Number(configDraft.fours),
      rounds: Number(configDraft.rounds)
    }
    const invalid = preconSettingsError(next)
    if (invalid) {
      setConfigError(invalid)
      return
    }
    const settingsNext = normalizePreconSettings(next)
    setDraft({
      names: resizePreconNames(names, settingsNext.players),
      rounds: [],
      settings: settingsNext,
      closed: false,
      dropped: Array.from({ length: settingsNext.players }, () => false),
      droppedRound: Array.from({ length: settingsNext.players }, () => null)
    })
    setTabOverride(0)
    setConfigError(null)
    setConfigOpen(false)
  }

  const openDrop = (index: number) => {
    if (closed || dropped[index] === true) return
    setDropIndex(index)
    setDropError(null)
  }

  const confirmDrop = () => {
    if (dropIndex === null) return
    const nextDropped = dropped.map((flag, index) =>
      index === dropIndex ? true : flag
    )
    const nextDroppedRound = droppedRound.map((round, index) =>
      index === dropIndex ? rounds.length : round
    )
    setDraft({
      names,
      rounds,
      settings,
      closed,
      dropped: nextDropped,
      droppedRound: nextDroppedRound
    })
    setDropIndex(null)
    setError(null)
  }

  const launchNext = (settingsNext = settings) => {
    const sizes = preconSettingsSizes(settingsNext)
    try {
      setDraft({
        names,
        settings: settingsNext,
        closed: false,
        rounds: [
          ...rounds,
          {
            tables: pairPreconNextRound(
              rounds,
              settingsNext,
              sizes,
              names,
              tieOrder,
              activePlayers
            ),
            results: emptyPreconResults(settingsNext, sizes)
          }
        ]
      })
      setError(null)
      setTableFilter('all')
      setReportView(false)
      setTabOverride(rounds.length + 1)
      setLayoutOpen(false)
      setPendingLaunch(null)
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : 'No se pudo lanzar la siguiente ronda.'
      )
    }
  }

  const requestLaunchNext = () => {
    if (layoutStale || droppedThisRound.length > 0) {
      openLayoutForLaunch('next')
      return
    }
    launchNext()
  }

  const confirmLayoutAndLaunch = () => {
    const threes = Number(dropThrees)
    const fours = Number(dropFours)
    const invalid = preconSeatPlanError(activePlayers.length, threes, fours)
    if (invalid) {
      setDropError(invalid)
      return
    }
    const settingsNext = {
      ...settings,
      threes,
      fours,
      players: settings.players
    }
    if (pendingLaunch === 'first') {
      commitRound(settingsNext)
      setLayoutOpen(false)
      setPendingLaunch(null)
      return
    }
    launchNext(settingsNext)
  }

  const updateResult = (tableIndex: number, next: PreconTableResult) => {
    if (!activeRound) return
    setDraft({
      names,
      settings,
      closed,
      rounds: rounds.map((round, index) =>
        index === rounds.length - 1
          ? {
              ...round,
              results: round.results.map((result, resultIndex) =>
                resultIndex === tableIndex ? next : result
              )
            }
          : round
      )
    })
  }

  const standings = useMemo(
    () => preconStandings(rounds, names, tieOrder, dropped),
    [dropped, names, rounds, tieOrder]
  )

  const closeTournament = () => {
    if (!canClose) return
    setDraft({ names, rounds, settings, closed: true })
    setError(null)
  }

  const reopenTournament = () => {
    setDraft({ names, rounds, settings, closed: false })
  }

  const shareText = useMemo(() => {
    if (!viewedTables) return ''
    const lines = [`*Ronda ${tab}*`, '']
    viewedTables.forEach((seats, index) => {
      lines.push(`*Mesa ${index + 1}*`)
      seats.forEach((playerIndex, seat) => {
        const name = names[playerIndex]?.trim() || 'Sin nombre'
        lines.push(`${seat + 1}.- ${name}`)
      })
      lines.push('')
    })
    if (tablePrizes.length > 0) {
      lines.push('*Premios*')
      for (const prize of tablePrizes) {
        lines.push(
          prize.tied
            ? `Mesa ${prize.tableIndex + 1}: empate`
            : `Mesa ${prize.tableIndex + 1}: ${prize.name}`
        )
      }
    }
    return lines.join('\n').trim()
  }, [names, tab, tablePrizes, viewedTables])

  const copyShareText = async () => {
    try {
      await navigator.clipboard.writeText(shareText)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      setError('No se pudo copiar el mensaje.')
    }
  }

  const sendShareText = () => {
    const url = `https://wa.me/?text=${encodeURIComponent(shareText)}`
    window.open(url, '_blank', 'noopener,noreferrer')
  }

  return (
    <Box
      sx={t => ({
        minHeight: '100dvh',
        py: 4,
        background: `linear-gradient(165deg, ${alpha(t.palette.primary.main, 0.05)} 0%, ${t.palette.background.default} 42%)`
      })}
    >
      <Container maxWidth="md">
        <AdminStorePageHeading>
          <Stack direction="row" spacing={1.5} alignItems="flex-start">
            <Box
              sx={{
                width: 48,
                height: 48,
                borderRadius: 2,
                display: 'grid',
                placeItems: 'center',
                bgcolor: t => alpha(t.palette.primary.main, 0.1),
                color: 'primary.main',
                flexShrink: 0
              }}
            >
              <CasinoOutlined />
            </Box>
            <Box sx={{ minWidth: 0 }}>
              <Stack
                direction="row"
                spacing={1}
                alignItems="center"
                justifyContent="space-between"
                flexWrap="wrap"
                useFlexGap
              >
                <Typography
                  variant="h4"
                  component="h1"
                  sx={{ fontWeight: 800 }}
                >
                  Precon
                </Typography>
                <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                  <PreconRaffle
                    players={activePlayers.map(index => ({
                      index,
                      name: names[index]?.trim() || `Jugador ${index + 1}`
                    }))}
                  />
                  <Button
                    variant="outlined"
                    startIcon={<SettingsOutlined />}
                    onClick={openConfig}
                  >
                    Configuración
                  </Button>
                </Stack>
              </Stack>
              <Typography
                variant="body2"
                color="text.secondary"
                sx={{ mt: 0.75, maxWidth: 560, lineHeight: 1.6 }}
              >
                Antes de empezar eliges las mesas de 3 y de 4. Con eso quedan
                los {activePlayers.length} jugadores. En cada mesa anota los
                puntos a mano y finaliza la mesa. Con dos rondas terminadas
                puedes cerrar el torneo.
                {sixteenPods
                  ? ' Con 16 jugadores, la primera ronda es al azar. Después se sientan juntos quienes sacaron 3, 2, 1 y 0: mesa 1 los 3, mesa 2 los 2, mesa 3 los 1 y mesa 4 los 0. Al terminar esa ronda se premia al ganador de cada mesa.'
                  : ''}
              </Typography>
              <Typography
                variant="caption"
                color="text.secondary"
                sx={{ display: 'block', mt: 0.75 }}
              >
                {saveState === 'saving'
                  ? 'Guardando el torneo…'
                  : saveState === 'saved'
                    ? 'Torneo guardado. Las mesas llevan las vidas en el enlace público.'
                    : saveState === 'error'
                      ? 'No se pudo guardar el torneo en la tienda.'
                      : 'El torneo se guarda en la tienda para verlo desde otro dispositivo.'}
              </Typography>
            </Box>
          </Stack>
        </AdminStorePageHeading>

        <PreconRoundTimer round={tab > 0 ? tab : null} />

        <Box sx={{ mt: 3 }}>
          <Tabs
            value={tab}
            onChange={(_event, value: number) => setTabOverride(value)}
            variant="scrollable"
            scrollButtons="auto"
          >
            <Tab label="Jugadores" />
            {rounds.map((round, index) => (
              <Tab key={index} label={`Ronda ${index + 1}`} value={index + 1} />
            ))}
          </Tabs>

          {tab === 0 ? (
            <Paper variant="outlined" sx={{ p: 2, borderRadius: 3, mt: 2 }}>
              <Box
                sx={{
                  display: 'grid',
                  gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' },
                  gap: 1.5
                }}
              >
                {names.map((name, index) => (
                  <Stack key={index} direction="row" spacing={1}>
                    <TextField
                      label={
                        dropped[index]
                          ? `Jugador ${index + 1} · de baja`
                          : `Jugador ${index + 1}`
                      }
                      value={name}
                      disabled={dropped[index] === true}
                      onChange={event => {
                        const next = [...names]
                        next[index] = event.target.value
                        setDraft({ names: next, rounds, settings, closed })
                      }}
                      fullWidth
                      autoComplete="off"
                    />
                    <Button
                      color="inherit"
                      disabled={closed || dropped[index] === true}
                      onClick={() => openDrop(index)}
                    >
                      Baja
                    </Button>
                  </Stack>
                ))}
              </Box>

              {duplicateNames.length > 0 ? (
                <Alert severity="warning" sx={{ mt: 2 }}>
                  Hay nombres repetidos. Distínguelos antes de sentarlos, si no
                  las mesas se leen igual.
                </Alert>
              ) : null}
              {error ? (
                <Alert severity="error" sx={{ mt: 2 }}>
                  {error}
                </Alert>
              ) : null}

              <Stack
                direction={{ xs: 'column', sm: 'row' }}
                spacing={1.5}
                sx={{ mt: 2 }}
              >
                <Button
                  variant="contained"
                  startIcon={<CasinoOutlined />}
                  onClick={assignRound}
                  disabled={!ready}
                >
                  Asignar primera ronda
                </Button>
                <Button variant="outlined" onClick={fillSampleNames}>
                  Rellenar {settings.players} nombres
                </Button>
                <Button
                  variant="text"
                  color="inherit"
                  startIcon={<RestartAlt />}
                  onClick={clearAll}
                >
                  Borrar lista
                </Button>
              </Stack>
              <Typography
                variant="caption"
                color="text.secondary"
                sx={{ display: 'block', mt: 1.5 }}
              >
                Quedan {activePlayers.length} jugadores ·{' '}
                {preconLayoutLabelFromSizes(preconSettingsSizes(settings))}. El
                torneo se guarda en la tienda y se puede abrir desde otro
                dispositivo.
              </Typography>
            </Paper>
          ) : (
            <Box sx={{ mt: 2 }}>
              <Stack
                direction={{ xs: 'column', sm: 'row' }}
                spacing={1.5}
                alignItems={{ xs: 'stretch', sm: 'center' }}
                justifyContent="space-between"
                sx={{ mb: 1.5 }}
              >
                <Box>
                  <Typography variant="h6" sx={{ fontWeight: 800 }}>
                    Ronda {tab}
                  </Typography>
                  <Typography variant="body2" color="text.secondary">
                    {activePlayers.length} jugadores ·{' '}
                    {preconLayoutLabelFromSizes(preconSettingsSizes(settings))}
                    {sixteenPods && tab >= 2
                      ? ' · mesa 1 los 3, mesa 2 los 2, mesa 3 los 1, mesa 4 los 0'
                      : ''}
                  </Typography>
                </Box>
                <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
                  {canClose ? (
                    <Button
                      variant="contained"
                      color="success"
                      onClick={closeTournament}
                    >
                      Cerrar torneo
                    </Button>
                  ) : null}
                  {closed ? (
                    <Button variant="text" onClick={reopenTournament}>
                      Reabrir
                    </Button>
                  ) : null}
                  {editingRound && canLaunchNext ? (
                    <Button variant="contained" onClick={requestLaunchNext}>
                      Lanzar ronda {roundNumber + 1}
                    </Button>
                  ) : null}
                  {editingRound && rounds.length === 1 && !closed ? (
                    <Button
                      variant="outlined"
                      startIcon={<CasinoOutlined />}
                      onClick={assignRound}
                      disabled={!ready}
                    >
                      Volver a sortear
                    </Button>
                  ) : null}
                </Stack>
              </Stack>
              {closed ? (
                <Alert severity="success" sx={{ mb: 1.5 }}>
                  Torneo cerrado en la ronda {rounds.length}. El standing usa
                  los puntos de partida, el win rate y, si empatan, la mesa más
                  alta. Si siguen empatados, el orden es al azar.
                </Alert>
              ) : null}
              {error ? (
                <Alert severity="error" sx={{ mb: 1.5 }}>
                  {error}
                </Alert>
              ) : null}
              {editingRound && droppedThisRound.length > 0 ? (
                <Alert severity="warning" sx={{ mb: 1.5 }}>
                  En esta ronda se dio de baja {droppedThisRound.join(', ')}.
                  Las mesas se reordenan al lanzar la siguiente ronda.
                </Alert>
              ) : null}
              {viewedTables && viewedResults ? (
                <Stack spacing={2}>
                  <Stack direction="row" spacing={1} alignItems="center">
                    <Typography
                      variant="body2"
                      sx={{ fontWeight: reportView ? 500 : 800 }}
                    >
                      Compartir mesas
                    </Typography>
                    <Switch
                      checked={reportView}
                      onChange={(_event, checked) => setReportView(checked)}
                      inputProps={{
                        'aria-label':
                          'Cambiar entre compartir mesas y reportar resultado'
                      }}
                    />
                    <Typography
                      variant="body2"
                      sx={{ fontWeight: reportView ? 800 : 500 }}
                    >
                      Reportar resultado
                    </Typography>
                  </Stack>
                  {reportView ? (
                    <>
                      <ToggleButtonGroup
                        exclusive
                        size="small"
                        value={tableFilter}
                        onChange={(_event, value: TableFilter | null) => {
                          if (value) setTableFilter(value)
                        }}
                        sx={{ alignSelf: 'flex-start' }}
                      >
                        <ToggleButton value="all">Todas</ToggleButton>
                        <ToggleButton value="open">
                          En curso (
                          {
                            viewedResults.filter(result => !result.finished)
                              .length
                          }
                          )
                        </ToggleButton>
                        <ToggleButton value="done">
                          Completadas (
                          {
                            viewedResults.filter(result => result.finished)
                              .length
                          }
                          )
                        </ToggleButton>
                      </ToggleButtonGroup>
                      {viewedResults.every(
                        result => !tableMatches(result.finished, tableFilter)
                      ) ? (
                        <Alert severity="info">
                          {tableFilter === 'done'
                            ? 'Todavía no hay mesas completadas en esta ronda.'
                            : 'No hay mesas en curso. Esta ronda está completa.'}
                        </Alert>
                      ) : (
                        <Box
                          sx={{
                            display: 'grid',
                            gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' },
                            gap: 1.5
                          }}
                        >
                          {viewedTables.map((seats, tableIndex) => {
                            const result = viewedResults[tableIndex]
                            if (
                              !result ||
                              !tableMatches(result.finished, tableFilter)
                            ) {
                              return null
                            }
                            return (
                              <Paper
                                key={tableIndex}
                                variant="outlined"
                                sx={{
                                  p: 2,
                                  borderRadius: 3,
                                  borderColor: result.finished
                                    ? 'success.main'
                                    : 'divider'
                                }}
                              >
                                <Stack
                                  direction="row"
                                  sx={{
                                    alignItems: 'baseline',
                                    justifyContent: 'space-between',
                                    mb: 1.5
                                  }}
                                >
                                  <Typography sx={{ fontWeight: 800 }}>
                                    Mesa {tableIndex + 1}
                                  </Typography>
                                  <Typography
                                    variant="caption"
                                    color="text.secondary"
                                  >
                                    Vida
                                  </Typography>
                                </Stack>
                                <Stack spacing={1.5}>
                                  {seats.map((playerIndex, seat) => (
                                    <Stack
                                      key={playerIndex}
                                      direction="row"
                                      spacing={1}
                                      alignItems="center"
                                      justifyContent="space-between"
                                    >
                                      <Stack
                                        direction="row"
                                        spacing={1}
                                        sx={{
                                          alignItems: 'center',
                                          minWidth: 0
                                        }}
                                      >
                                        <Typography
                                          sx={{
                                            fontWeight: 700,
                                            lineHeight: 1.3
                                          }}
                                        >
                                          {seat + 1}.-{' '}
                                          {names[playerIndex]?.trim() ||
                                            'Sin nombre'}
                                          {dropped[playerIndex]
                                            ? ' · de baja'
                                            : ''}
                                        </Typography>
                                        {editingRound &&
                                        !closed &&
                                        dropped[playerIndex] !== true ? (
                                          <Button
                                            size="small"
                                            color="inherit"
                                            onClick={() =>
                                              openDrop(playerIndex)
                                            }
                                          >
                                            Baja
                                          </Button>
                                        ) : null}
                                      </Stack>
                                      <Stack
                                        direction="row"
                                        spacing={1}
                                        sx={{ alignItems: 'center' }}
                                      >
                                        <Typography
                                          variant="body2"
                                          color="text.secondary"
                                          sx={{
                                            minWidth: 52,
                                            textAlign: 'right',
                                            fontWeight: 700
                                          }}
                                        >
                                          {result.lives[seat] ?? 40}
                                          {Math.max(
                                            0,
                                            ...(result.commanderDamage[seat] ??
                                              [])
                                          ) > 0
                                            ? ` · cmd ${Math.max(
                                                0,
                                                ...(result.commanderDamage[
                                                  seat
                                                ] ?? [])
                                              )}`
                                            : ''}
                                        </Typography>
                                        <TextField
                                          type="number"
                                          size="small"
                                          label="Puntos"
                                          disabled={
                                            !editingRound ||
                                            result.finished ||
                                            closed
                                          }
                                          value={result.points[seat] ?? 0}
                                          onChange={event => {
                                            updateResult(
                                              tableIndex,
                                              withPreconPoints(
                                                result,
                                                seat,
                                                Number(event.target.value)
                                              )
                                            )
                                          }}
                                          sx={{ width: 112 }}
                                          slotProps={{ htmlInput: { min: 0 } }}
                                        />
                                      </Stack>
                                    </Stack>
                                  ))}
                                </Stack>
                                {editingRound && !result.finished && !closed ? (
                                  <Button
                                    fullWidth
                                    variant="outlined"
                                    onClick={() => {
                                      updateResult(
                                        tableIndex,
                                        withPreconFinished(result, true)
                                      )
                                    }}
                                    sx={{ mt: 1.5 }}
                                  >
                                    Finalizar mesa
                                  </Button>
                                ) : null}
                                {editingRound && result.finished && !closed ? (
                                  <Button
                                    size="small"
                                    color="inherit"
                                    onClick={() => {
                                      updateResult(
                                        tableIndex,
                                        withPreconFinished(result, false)
                                      )
                                    }}
                                    sx={{ mt: 0.5 }}
                                  >
                                    Corregir
                                  </Button>
                                ) : null}
                              </Paper>
                            )
                          })}
                        </Box>
                      )}
                      {tablePrizes.length > 0 ? (
                        <Paper
                          variant="outlined"
                          sx={{ p: 2, borderRadius: 3 }}
                        >
                          <Typography sx={{ fontWeight: 800, mb: 1.25 }}>
                            Ganadores de cada mesa
                          </Typography>
                          <Stack spacing={0.75}>
                            {tablePrizes.map(prize => (
                              <Typography key={prize.tableIndex}>
                                Mesa {prize.tableIndex + 1}:{' '}
                                {prize.tied
                                  ? 'empate, sin ganador único'
                                  : prize.name}
                              </Typography>
                            ))}
                          </Stack>
                        </Paper>
                      ) : null}
                      <Paper variant="outlined" sx={{ p: 2, borderRadius: 3 }}>
                        <Typography sx={{ fontWeight: 800, mb: 1.25 }}>
                          {closed ? 'Standing final' : 'Standing'}
                        </Typography>
                        <Stack spacing={0.75}>
                          {standings.map((row, index) => (
                            <Stack
                              key={row.playerIndex}
                              direction="row"
                              spacing={1}
                              alignItems="baseline"
                            >
                              <Typography sx={{ width: 24, fontWeight: 800 }}>
                                {index + 1}
                              </Typography>
                              <Typography sx={{ flex: 1, fontWeight: 600 }}>
                                {row.name}
                              </Typography>
                              <Typography
                                sx={{
                                  width: 88,
                                  textAlign: 'right',
                                  fontWeight: 800,
                                  color:
                                    row.points === null
                                      ? 'text.secondary'
                                      : 'text.primary'
                                }}
                              >
                                {row.points === null
                                  ? 'Sin anotar'
                                  : row.points}
                              </Typography>
                              <Typography
                                sx={{
                                  width: 72,
                                  textAlign: 'right',
                                  fontVariantNumeric: 'tabular-nums',
                                  color:
                                    row.winRate === null
                                      ? 'text.secondary'
                                      : 'text.primary'
                                }}
                              >
                                {row.winRate === null
                                  ? '—'
                                  : formatWinRate(row.winRate)}
                              </Typography>
                            </Stack>
                          ))}
                        </Stack>
                      </Paper>
                    </>
                  ) : (
                    <>
                      <Stack
                        direction={{ xs: 'column', sm: 'row' }}
                        spacing={1}
                      >
                        <Button
                          variant="contained"
                          color="success"
                          startIcon={<WhatsApp />}
                          onClick={sendShareText}
                        >
                          Enviar por WhatsApp
                        </Button>
                        <Button
                          variant="outlined"
                          startIcon={<ContentCopy />}
                          onClick={() => {
                            void copyShareText()
                          }}
                        >
                          {copied ? 'Copiado' : 'Copiar mensaje'}
                        </Button>
                      </Stack>
                      <Box
                        sx={{
                          display: 'grid',
                          gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' },
                          gap: 1.5
                        }}
                      >
                        {viewedTables.map((seats, tableIndex) => (
                          <Paper
                            key={tableIndex}
                            variant="outlined"
                            sx={{ p: 2, borderRadius: 3 }}
                          >
                            <Typography sx={{ fontWeight: 800, mb: 1 }}>
                              Mesa {tableIndex + 1}
                            </Typography>
                            <Stack spacing={0.5}>
                              {seats.map((playerIndex, seat) => (
                                <Stack
                                  key={playerIndex}
                                  direction="row"
                                  spacing={1}
                                  sx={{ alignItems: 'center' }}
                                >
                                  <Typography
                                    sx={{ fontWeight: 700, lineHeight: 1.4 }}
                                  >
                                    {seat + 1}.-{' '}
                                    {names[playerIndex]?.trim() || 'Sin nombre'}
                                    {dropped[playerIndex] ? ' · de baja' : ''}
                                  </Typography>
                                  {editingRound &&
                                  !closed &&
                                  dropped[playerIndex] !== true ? (
                                    <Button
                                      size="small"
                                      color="inherit"
                                      onClick={() => openDrop(playerIndex)}
                                    >
                                      Baja
                                    </Button>
                                  ) : null}
                                </Stack>
                              ))}
                            </Stack>
                          </Paper>
                        ))}
                      </Box>
                    </>
                  )}
                </Stack>
              ) : (
                <Alert severity="info">
                  Todavía no hay mesas. Anota a los {activePlayers.length} en
                  Jugadores y asigna la ronda.
                </Alert>
              )}
            </Box>
          )}
        </Box>
        <Dialog
          open={configOpen}
          onClose={() => setConfigOpen(false)}
          fullWidth
        >
          <DialogTitle>Configuración del precon</DialogTitle>
          <DialogContent>
            <Stack spacing={2} sx={{ pt: 1 }}>
              {tournamentStarted ? (
                <Alert severity="info">
                  El torneo ya comenzó. Borra la lista para poder cambiar la
                  configuración.
                </Alert>
              ) : null}
              <TextField
                label="Mesas de 3"
                type="number"
                value={configDraft.threes}
                onChange={event =>
                  setConfigDraft(current => ({
                    ...current,
                    threes: event.target.value
                  }))
                }
                helperText="Sin mínimo. Cada una suma 3 jugadores."
                disabled={tournamentStarted}
                fullWidth
                slotProps={{ htmlInput: { min: 0, step: 1 } }}
              />
              <TextField
                label="Mesas de 4"
                type="number"
                value={configDraft.fours}
                onChange={event =>
                  setConfigDraft(current => ({
                    ...current,
                    fours: event.target.value
                  }))
                }
                helperText="Sin mínimo. Cada una suma 4 jugadores."
                disabled={tournamentStarted}
                fullWidth
                slotProps={{ htmlInput: { min: 0, step: 1 } }}
              />
              <Alert severity="info">
                {Number.isInteger(Number(configDraft.threes)) &&
                Number.isInteger(Number(configDraft.fours)) &&
                Number(configDraft.threes) >= 0 &&
                Number(configDraft.fours) >= 0
                  ? `Se inscriben ${Number(configDraft.threes) * 3 + Number(configDraft.fours) * 4} jugadores. El máximo es ${PRECON_MAX_PLAYERS}.`
                  : 'Indica cuántas mesas de 3 y de 4.'}
              </Alert>
              <TextField
                label="Rondas"
                type="number"
                value={configDraft.rounds}
                onChange={event =>
                  setConfigDraft(current => ({
                    ...current,
                    rounds: event.target.value
                  }))
                }
                helperText="De 1 a 5."
                disabled={tournamentStarted}
                fullWidth
                slotProps={{ htmlInput: { min: 1, max: 5 } }}
              />
              {configError ? (
                <Alert severity="error">{configError}</Alert>
              ) : null}
            </Stack>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setConfigOpen(false)}>Cancelar</Button>
            <Button
              variant="contained"
              onClick={saveConfig}
              disabled={tournamentStarted}
            >
              Guardar
            </Button>
          </DialogActions>
        </Dialog>
        <Dialog
          open={dropIndex !== null}
          onClose={() => setDropIndex(null)}
          fullWidth
        >
          <DialogTitle>Dar de baja</DialogTitle>
          <DialogContent>
            <Stack spacing={2} sx={{ pt: 1 }}>
              <DialogContentText>
                {dropIndex !== null
                  ? `${names[dropIndex]?.trim() || 'Este jugador'} sale del torneo. La ronda actual sigue igual. Antes de lanzar la siguiente te pediré las mesas de 3 y de 4.`
                  : ''}
              </DialogContentText>
            </Stack>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setDropIndex(null)}>Cancelar</Button>
            <Button variant="contained" onClick={confirmDrop}>
              Dar de baja
            </Button>
          </DialogActions>
        </Dialog>
        <Dialog
          open={layoutOpen}
          onClose={() => {
            setLayoutOpen(false)
            setPendingLaunch(null)
          }}
          fullWidth
        >
          <DialogTitle>Reordenar mesas</DialogTitle>
          <DialogContent>
            <Stack spacing={2} sx={{ pt: 1 }}>
              <Alert severity="warning">
                {droppedThisRound.length > 0
                  ? `En esta ronda se dio de baja ${droppedThisRound.join(', ')}. Quedan ${activePlayers.length} jugadores.`
                  : `Quedan ${activePlayers.length} jugadores y las mesas actuales ya no calzan.`}
              </Alert>
              <DialogContentText>
                {pendingLaunch === 'first'
                  ? 'Elige las mesas de 3 y de 4 para armar la ronda.'
                  : 'Elige las mesas de 3 y de 4 para la siguiente ronda.'}
              </DialogContentText>
              <TextField
                label="Mesas de 3"
                type="number"
                value={dropThrees}
                onChange={event => {
                  setDropThrees(event.target.value)
                  setDropError(null)
                }}
                fullWidth
                slotProps={{ htmlInput: { min: 0, step: 1 } }}
              />
              <TextField
                label="Mesas de 4"
                type="number"
                value={dropFours}
                onChange={event => {
                  setDropFours(event.target.value)
                  setDropError(null)
                }}
                fullWidth
                slotProps={{ htmlInput: { min: 0, step: 1 } }}
              />
              {dropError ? <Alert severity="error">{dropError}</Alert> : null}
            </Stack>
          </DialogContent>
          <DialogActions>
            <Button
              onClick={() => {
                setLayoutOpen(false)
                setPendingLaunch(null)
              }}
            >
              Cancelar
            </Button>
            <Button
              variant="contained"
              onClick={confirmLayoutAndLaunch}
              disabled={preconTableSizes(activePlayers.length).length === 0}
            >
              {pendingLaunch === 'first'
                ? 'Armar mesas y sortear'
                : 'Armar mesas y lanzar'}
            </Button>
          </DialogActions>
        </Dialog>
        <Dialog open={reshuffleOpen} onClose={() => setReshuffleOpen(false)}>
          <DialogTitle>Volver a sortear</DialogTitle>
          <DialogContent>
            <DialogContentText>
              Se sortea de nuevo la primera ronda y se borran los puntajes ya
              anotados.
            </DialogContentText>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setReshuffleOpen(false)}>Cancelar</Button>
            <Button
              variant="contained"
              onClick={() => {
                setReshuffleOpen(false)
                if (layoutStale || droppedThisRound.length > 0) {
                  openLayoutForLaunch('first')
                  return
                }
                commitRound()
              }}
            >
              Sortear
            </Button>
          </DialogActions>
        </Dialog>
      </Container>
    </Box>
  )
}
