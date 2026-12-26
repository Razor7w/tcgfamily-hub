'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Alert from '@mui/material/Alert'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Paper from '@mui/material/Paper'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import { alpha } from '@mui/material/styles'
import BrandLogo from '@/components/brand/BrandLogo'
import PreconCountdown from '@/components/precon/PreconCountdown'
import PreconLifeBoard from '@/precon/[token]/PreconLifeBoard'
import {
  alertPreconTimerEnded,
  armPreconTimerAlert
} from '@/lib/precon-timer-alert'
import {
  formatPreconCountdown,
  preconTimerRemainingMs,
  preconTimerStatusLabel,
  type PreconTimerSnapshot
} from '@/lib/precon-timer'
import type { PreconPublicEvent } from '@/lib/precon-tournament'

type PublicResponse = PreconTimerSnapshot & {
  event?: PreconPublicEvent | null
  error?: string
}

const TABLE_KEY = 'tcgfamily-hub:precon-public-table'
const LIFE_REPORT_MS = 5000

function sameLives(left: readonly number[], right: readonly number[]) {
  return (
    left.length === right.length &&
    left.every((life, index) => life === right[index])
  )
}

function sameCommanderDamage(
  left: readonly (readonly number[])[],
  right: readonly (readonly number[])[]
) {
  return (
    left.length === right.length &&
    left.every((row, index) => sameLives(row, right[index] ?? []))
  )
}

function tableCommanderDamage(
  table: PreconPublicEvent['tables'][number]
): number[][] {
  return table.seats.map(seat => [...seat.commanderDamage])
}

function withTableState(
  event: PreconPublicEvent,
  tableIndex: number,
  lives: readonly number[],
  commanderDamage: readonly (readonly number[])[]
): PreconPublicEvent {
  return {
    ...event,
    tables: event.tables.map(table =>
      table.tableIndex === tableIndex
        ? {
            ...table,
            seats: table.seats.map((seat, index) => ({
              ...seat,
              life: lives[index] ?? seat.life,
              commanderDamage: [
                ...(commanderDamage[index] ?? seat.commanderDamage)
              ]
            }))
          }
        : table
    )
  }
}

export default function PublicPreconTimer({ token }: { token: string }) {
  const [snapshot, setSnapshot] = useState<PreconTimerSnapshot | null>(null)
  const [event, setEvent] = useState<PreconPublicEvent | null>(null)
  const [fetchedAt, setFetchedAt] = useState(() => Date.now())
  const [error, setError] = useState<string | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const [armed, setArmed] = useState(false)
  const [tableIndex, setTableIndex] = useState<number | null>(null)
  const dirtyLives = useRef<number[] | null>(null)
  const dirtyCommander = useRef<number[][] | null>(null)
  const dirtyTable = useRef<number | null>(null)
  const dirtyRound = useRef<number | null>(null)
  const lastLifeChangeAt = useRef(0)
  const reportTimer = useRef<number | null>(null)
  const reporting = useRef(false)
  const eventRef = useRef(event)
  const tableIndexRef = useRef(tableIndex)
  const flushLivesRef = useRef<(force?: boolean) => Promise<void>>(
    async () => undefined
  )
  eventRef.current = event
  tableIndexRef.current = tableIndex

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 250)
    return () => window.clearInterval(id)
  }, [])

  const applyEvent = useCallback((next: PreconPublicEvent | null) => {
    const pending = dirtyLives.current
    const pendingCommander = dirtyCommander.current
    const pendingTable = dirtyTable.current
    const merged =
      next && pending && pendingCommander && pendingTable !== null
        ? withTableState(next, pendingTable, pending, pendingCommander)
        : next
    setEvent(merged)
    setTableIndex(current => {
      if (current === null || !merged) return current
      return merged.tables.some(table => table.tableIndex === current)
        ? current
        : null
    })
  }, [])

  const load = useCallback(async () => {
    try {
      const response = await fetch(`/api/public/precon/${token}`, {
        cache: 'no-store'
      })
      const data = (await response.json()) as PublicResponse
      if (!response.ok) {
        setSnapshot(null)
        setEvent(null)
        setError(data.error ?? 'Este enlace no existe.')
        return
      }
      setError(null)
      setSnapshot(data)
      setFetchedAt(Date.now())
      applyEvent(data.event ?? null)
    } catch {
      setError('No se pudo leer el torneo.')
    }
  }, [applyEvent, token])

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    try {
      const stored = sessionStorage.getItem(`${TABLE_KEY}:${token}`)
      if (stored === null) return
      const parsed = Number(stored)
      if (Number.isInteger(parsed) && parsed >= 0) setTableIndex(parsed)
    } catch {
      // Sigue sin mesa elegida si el navegador bloquea el almacenamiento.
    }
  }, [token])

  const selected = useMemo(
    () => event?.tables.find(table => table.tableIndex === tableIndex) ?? null,
    [event, tableIndex]
  )

  const chooseTable = (index: number) => {
    armPreconTimerAlert()
    setTableIndex(index)
    setError(null)
    try {
      sessionStorage.setItem(`${TABLE_KEY}:${token}`, String(index))
    } catch {
      // La mesa queda solo en esta visita.
    }
  }

  const clearReportTimer = () => {
    if (reportTimer.current !== null) {
      window.clearTimeout(reportTimer.current)
      reportTimer.current = null
    }
  }

  const flushLives = async (force = false) => {
    const lives = dirtyLives.current
    const commanderDamage = dirtyCommander.current
    const table = dirtyTable.current
    const round = dirtyRound.current
    if (
      !lives ||
      !commanderDamage ||
      table === null ||
      round === null ||
      reporting.current
    ) {
      return
    }
    if (!force && Date.now() - lastLifeChangeAt.current < LIFE_REPORT_MS) {
      return
    }
    reporting.current = true
    setError(null)
    try {
      const response = await fetch(`/api/public/precon/${token}/life`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          round,
          tableIndex: table,
          lives,
          commanderDamage
        })
      })
      const data = (await response.json()) as {
        event?: PreconPublicEvent
        error?: string
      }
      if (!response.ok) {
        setError(data.error ?? 'No se pudo guardar la vida.')
        if (data.event) applyEvent(data.event)
        scheduleLifeReport()
        return
      }
      if (
        dirtyLives.current &&
        dirtyCommander.current &&
        sameLives(dirtyLives.current, lives) &&
        sameCommanderDamage(dirtyCommander.current, commanderDamage)
      ) {
        dirtyLives.current = null
        dirtyCommander.current = null
        dirtyTable.current = null
        dirtyRound.current = null
      }
      if (data.event) applyEvent(data.event)
      void load()
    } catch {
      setError('No se pudo guardar la vida.')
      scheduleLifeReport()
    } finally {
      reporting.current = false
      if (
        dirtyLives.current &&
        Date.now() - lastLifeChangeAt.current >= LIFE_REPORT_MS
      ) {
        void flushLives()
      }
    }
  }

  const scheduleLifeReport = () => {
    clearReportTimer()
    reportTimer.current = window.setTimeout(() => {
      reportTimer.current = null
      void flushLives()
    }, LIFE_REPORT_MS)
  }

  const markLivesDirty = (lives: number[], commanderDamage: number[][]) => {
    const currentEvent = eventRef.current
    const currentTable = tableIndexRef.current
    if (!currentEvent || currentTable === null) return
    dirtyLives.current = lives
    dirtyCommander.current = commanderDamage
    dirtyTable.current = currentTable
    dirtyRound.current = currentEvent.round
    lastLifeChangeAt.current = Date.now()
    scheduleLifeReport()
  }

  const leaveTable = () => {
    void flushLives(true)
    setTableIndex(null)
    try {
      sessionStorage.removeItem(`${TABLE_KEY}:${token}`)
    } catch {
      // Sigue en esta visita.
    }
  }

  const changeLife = (seat: number, delta: number) => {
    if (!selected || selected.finished || event?.closed) return
    const lives = selected.seats.map((entry, index) =>
      index === seat
        ? Math.min(999, Math.max(-99, entry.life + delta))
        : entry.life
    )
    const commanderDamage = tableCommanderDamage(selected)
    setEvent(current =>
      current
        ? withTableState(current, selected.tableIndex, lives, commanderDamage)
        : current
    )
    markLivesDirty(lives, commanderDamage)
  }

  const changeCommanderDamage = (
    seat: number,
    fromSeat: number,
    delta: number
  ) => {
    if (!selected || selected.finished || event?.closed) return
    if (seat === fromSeat) return
    const commanderDamage = tableCommanderDamage(selected)
    const currentDamage = commanderDamage[seat]?.[fromSeat] ?? 0
    const nextDamage = Math.min(99, Math.max(0, currentDamage + delta))
    const applied = nextDamage - currentDamage
    if (applied === 0) return
    commanderDamage[seat] = (commanderDamage[seat] ?? []).map((value, index) =>
      index === fromSeat ? nextDamage : value
    )
    const lives = selected.seats.map((entry, index) =>
      index === seat
        ? Math.min(999, Math.max(-99, entry.life - applied))
        : entry.life
    )
    setEvent(current =>
      current
        ? withTableState(current, selected.tableIndex, lives, commanderDamage)
        : current
    )
    markLivesDirty(lives, commanderDamage)
  }

  const resetLives = () => {
    if (!selected || selected.finished || event?.closed) return
    const lives = selected.seats.map(() => 40)
    const commanderDamage = selected.seats.map(() =>
      selected.seats.map(() => 0)
    )
    setEvent(current =>
      current
        ? withTableState(current, selected.tableIndex, lives, commanderDamage)
        : current
    )
    markLivesDirty(lives, commanderDamage)
  }

  flushLivesRef.current = flushLives

  useEffect(() => {
    const flushIfHidden = () => {
      if (document.visibilityState === 'hidden')
        void flushLivesRef.current(true)
    }
    const flushOnLeave = () => {
      void flushLivesRef.current(true)
    }
    document.addEventListener('visibilitychange', flushIfHidden)
    window.addEventListener('pagehide', flushOnLeave)
    return () => {
      document.removeEventListener('visibilitychange', flushIfHidden)
      window.removeEventListener('pagehide', flushOnLeave)
      if (reportTimer.current !== null) {
        window.clearTimeout(reportTimer.current)
        reportTimer.current = null
      }
      void flushLivesRef.current(true)
    }
  }, [])

  const remaining = snapshot
    ? preconTimerRemainingMs(snapshot, fetchedAt, now)
    : 0
  const finished = snapshot?.status === 'running' && remaining === 0
  const urgent =
    snapshot?.status === 'running' && remaining > 0 && remaining <= 5 * 60_000
  const sawTimeLeft = useRef(false)

  useEffect(() => {
    if (!snapshot || snapshot.status !== 'running') {
      sawTimeLeft.current = false
      return
    }
    if (remaining > 0) {
      sawTimeLeft.current = true
      return
    }
    if (!sawTimeLeft.current) return
    sawTimeLeft.current = false
    alertPreconTimerEnded(snapshot.startedAt)
  }, [remaining, snapshot])
  const statusLine = !snapshot
    ? ''
    : finished
      ? 'Tiempo terminado'
      : snapshot.status === 'idle'
        ? 'La ronda todavía no empieza'
        : preconTimerStatusLabel(snapshot.status)
  const clock = snapshot ? formatPreconCountdown(remaining) : '--:--'
  const locked = Boolean(event?.closed || selected?.finished)

  if (selected && event && !event.closed) {
    return (
      <>
        <PreconLifeBoard
          table={selected}
          locked={locked}
          clock={clock}
          finished={finished}
          urgent={urgent}
          statusLine={statusLine}
          onDelta={changeLife}
          onCommanderDelta={changeCommanderDamage}
          onReset={resetLives}
          onLeave={leaveTable}
        />
        {error ? (
          <Alert
            severity="error"
            sx={{
              position: 'fixed',
              left: 12,
              right: 12,
              bottom: 12,
              zIndex: 30
            }}
          >
            {error}
          </Alert>
        ) : null}
      </>
    )
  }

  return (
    <Box
      sx={t => ({
        minHeight: '100dvh',
        px: 2,
        py: 3,
        display: 'grid',
        alignContent: 'start',
        justifyItems: 'start',
        background: `linear-gradient(165deg, ${alpha(t.palette.primary.main, 0.08)} 0%, ${t.palette.background.default} 46%)`
      })}
    >
      <Stack spacing={2} sx={{ width: 'min(100%, 560px)', mx: 'auto' }}>
        <BrandLogo size="sm" href="/" />
        <Typography
          variant="overline"
          color="text.secondary"
          sx={{ width: '100%', textAlign: { xs: 'center', sm: 'left' } }}
        >
          Precon
          {event?.round
            ? ` · Ronda ${event.round}`
            : snapshot?.round
              ? ` · Ronda ${snapshot.round}`
              : ''}
        </Typography>
        {snapshot ? (
          <PreconCountdown
            snapshot={snapshot}
            fetchedAt={fetchedAt}
            size="lg"
            centerOnMobile
            onExpire={() => alertPreconTimerEnded(snapshot.startedAt)}
          />
        ) : (
          <Typography
            sx={{
              width: '100%',
              fontWeight: 800,
              lineHeight: 1,
              textAlign: { xs: 'center', sm: 'left' },
              fontSize: { xs: '4.5rem', sm: '7.5rem' }
            }}
          >
            --:--
          </Typography>
        )}
        {finished ? (
          <Alert severity="warning" sx={{ width: '100%' }}>
            Tiempo terminado.
          </Alert>
        ) : statusLine ? (
          <Typography
            variant="h6"
            color="text.secondary"
            sx={{ width: '100%', textAlign: { xs: 'center', sm: 'left' } }}
          >
            {statusLine}
          </Typography>
        ) : null}
        {snapshot?.status === 'running' && !finished && !armed ? (
          <Button
            variant="outlined"
            onClick={() => {
              armPreconTimerAlert()
              setArmed(true)
            }}
          >
            Avisarme al terminar
          </Button>
        ) : null}
        {error ? <Alert severity="error">{error}</Alert> : null}

        {event && !event.closed ? (
          <Paper variant="outlined" sx={{ p: 2, borderRadius: 3 }}>
            <Stack spacing={1.5}>
              <Typography sx={{ fontWeight: 800 }}>Elige tu mesa</Typography>
              <Typography variant="body2" color="text.secondary">
                Toca la mesa donde estás jugando y lleva las vidas, como en
                Lotus. Empiezan en 40.
              </Typography>
              <Box
                sx={{
                  display: 'grid',
                  gridTemplateColumns: '1fr 1fr',
                  gap: 1
                }}
              >
                {event.tables.map(table => (
                  <Button
                    key={table.tableIndex}
                    variant={table.finished ? 'outlined' : 'contained'}
                    onClick={() => chooseTable(table.tableIndex)}
                    sx={{
                      minHeight: 72,
                      flexDirection: 'column',
                      alignItems: 'flex-start',
                      px: 1.5
                    }}
                  >
                    <Typography sx={{ fontWeight: 800 }}>
                      Mesa {table.tableIndex + 1}
                    </Typography>
                    <Typography variant="caption">
                      {table.finished ? 'Terminada' : 'En juego'}
                    </Typography>
                  </Button>
                ))}
              </Box>
            </Stack>
          </Paper>
        ) : event?.closed ? (
          <Alert severity="info">El torneo ya está cerrado.</Alert>
        ) : snapshot ? (
          <Alert severity="info">Todavía no hay mesas para esta ronda.</Alert>
        ) : null}
      </Stack>
    </Box>
  )
}
