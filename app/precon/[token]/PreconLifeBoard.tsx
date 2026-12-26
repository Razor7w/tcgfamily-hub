'use client'

import { useEffect, useRef, useState } from 'react'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import IconButton from '@mui/material/IconButton'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import { PRECON_COMMANDER_LETHAL } from '@/lib/precon-pairing'
import type { PreconPublicTable } from '@/lib/precon-tournament'

const SEAT_COLORS = ['#f0c400', '#e1062c', '#f3a6d4', '#2f6bff']

function seatFacing(seatCount: number, seat: number): 'up' | 'down' {
  if (seatCount === 4) return seat < 2 ? 'down' : 'up'
  if (seatCount === 3) return seat === 0 ? 'down' : 'up'
  return 'up'
}

function LifeSeat({
  name,
  life,
  color,
  facing,
  locked,
  commanderRole,
  targetName,
  commanderDamage,
  onDelta,
  onCommanderDelta,
  onOpenCommander,
  onCloseCommander
}: {
  name: string
  life: number
  color: string
  facing: 'up' | 'down'
  locked: boolean
  commanderRole: 'life' | 'receiver' | 'source'
  targetName: string
  commanderDamage: number
  onDelta: (delta: number) => void
  onCommanderDelta: (delta: number) => void
  onOpenCommander: () => void
  onCloseCommander: () => void
}) {
  const hold = useRef<number | null>(null)
  const repeated = useRef(false)
  const swipe = useRef<{ x: number; y: number } | null>(null)

  const clearHold = () => {
    if (hold.current !== null) {
      window.clearTimeout(hold.current)
      hold.current = null
    }
  }

  useEffect(() => () => clearHold(), [])

  const dealing = commanderRole === 'source'
  const receiving = commanderRole === 'receiver'

  const startHold = (delta: number) => {
    if (locked || receiving) return
    repeated.current = false
    clearHold()
    hold.current = window.setTimeout(() => {
      repeated.current = true
      if (dealing) onCommanderDelta(delta * 10)
      else onDelta(delta * 10)
    }, 420)
  }

  const endHold = (delta: number) => {
    if (locked || receiving) return
    const wasRepeat = repeated.current
    clearHold()
    if (!wasRepeat) {
      if (dealing) onCommanderDelta(delta)
      else onDelta(delta)
    }
  }

  const onSwipeStart = (event: React.PointerEvent) => {
    swipe.current = { x: event.clientX, y: event.clientY }
  }

  const onSwipeEnd = (event: React.PointerEvent) => {
    const start = swipe.current
    swipe.current = null
    if (!start) return
    const dx = event.clientX - start.x
    const dy = event.clientY - start.y
    if (Math.abs(dx) < 42 || Math.abs(dx) < Math.abs(dy)) return
    if (commanderRole === 'life') onOpenCommander()
    else onCloseCommander()
  }

  const lethal = commanderDamage >= PRECON_COMMANDER_LETHAL

  return (
    <Box
      onPointerDown={onSwipeStart}
      onPointerUp={onSwipeEnd}
      onPointerCancel={() => {
        swipe.current = null
      }}
      sx={{
        position: 'relative',
        width: '100%',
        height: '100%',
        minHeight: 0,
        bgcolor: receiving ? '#1a1a1a' : color,
        color: receiving ? '#f4f4f4' : '#1a1208',
        overflow: 'hidden',
        opacity: commanderRole === 'life' && life <= 0 ? 0.72 : 1,
        touchAction: 'none',
        userSelect: 'none'
      }}
    >
      <Box
        sx={{
          position: 'absolute',
          inset: 0,
          display: 'grid',
          gridTemplateColumns: '22% 1fr 22%',
          alignItems: 'stretch',
          transform: facing === 'down' ? 'rotate(180deg)' : 'none'
        }}
      >
        <Button
          disabled={locked || receiving}
          onPointerDown={event => {
            event.stopPropagation()
            event.currentTarget.setPointerCapture(event.pointerId)
            startHold(-1)
          }}
          onPointerUp={event => {
            event.stopPropagation()
            endHold(-1)
          }}
          onPointerCancel={clearHold}
          sx={{
            minWidth: 0,
            width: '100%',
            px: 0,
            borderRadius: 0,
            color: 'inherit',
            fontSize: { xs: '2.4rem', sm: '3rem' },
            fontWeight: 500,
            lineHeight: 1
          }}
        >
          −
        </Button>
        <Stack
          spacing={0.4}
          sx={{
            alignItems: 'center',
            justifyContent: 'center',
            px: 0.5,
            minWidth: 0
          }}
        >
          {receiving ? (
            <>
              <Typography
                sx={{
                  fontWeight: 800,
                  fontSize: '0.72rem',
                  letterSpacing: '0.04em',
                  textAlign: 'center',
                  lineHeight: 1.15
                }}
              >
                Recibe daño de comandante
              </Typography>
              <Typography
                sx={{
                  fontWeight: 800,
                  fontSize: { xs: '2.2rem', sm: '3rem' },
                  lineHeight: 0.95,
                  textAlign: 'center'
                }}
              >
                {name}
              </Typography>
              <Typography sx={{ fontWeight: 700, fontSize: '0.8rem' }}>
                Vida {life}
              </Typography>
              <Button
                size="small"
                onPointerDown={event => event.stopPropagation()}
                onClick={onCloseCommander}
                sx={{
                  mt: 0.25,
                  color: '#1c1c1c',
                  bgcolor: '#f0c400',
                  fontWeight: 800,
                  fontSize: '0.7rem',
                  px: 1,
                  '&:hover': { bgcolor: '#f0c400' }
                }}
              >
                Volver al juego
              </Button>
            </>
          ) : dealing ? (
            <>
              <Typography
                sx={{
                  fontWeight: 800,
                  fontSize: '0.72rem',
                  letterSpacing: '0.04em',
                  textAlign: 'center',
                  lineHeight: 1.15
                }}
              >
                Daño a {targetName}
              </Typography>
              <Typography
                sx={{
                  fontWeight: 800,
                  fontSize: { xs: '3.2rem', sm: '4.6rem' },
                  lineHeight: 0.9,
                  letterSpacing: '-0.06em',
                  fontVariantNumeric: 'tabular-nums',
                  color: lethal ? '#8f2d22' : 'inherit'
                }}
              >
                {commanderDamage}
              </Typography>
              <Typography
                sx={{
                  fontWeight: 800,
                  fontSize: '0.9rem',
                  maxWidth: '100%',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap'
                }}
              >
                {name}
              </Typography>
              {lethal ? (
                <Typography sx={{ fontWeight: 800, fontSize: '0.75rem' }}>
                  21 o más: fuera
                </Typography>
              ) : null}
            </>
          ) : (
            <>
              <Typography
                sx={{
                  fontWeight: 800,
                  fontSize: { xs: '3.6rem', sm: '5.2rem' },
                  lineHeight: 0.9,
                  letterSpacing: '-0.06em',
                  fontVariantNumeric: 'tabular-nums'
                }}
              >
                {life}
              </Typography>
              <Typography
                sx={{
                  fontWeight: 800,
                  fontSize: '0.95rem',
                  maxWidth: '100%',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap'
                }}
              >
                {name}
              </Typography>
            </>
          )}
        </Stack>
        <Button
          disabled={locked || receiving}
          onPointerDown={event => {
            event.stopPropagation()
            event.currentTarget.setPointerCapture(event.pointerId)
            startHold(1)
          }}
          onPointerUp={event => {
            event.stopPropagation()
            endHold(1)
          }}
          onPointerCancel={clearHold}
          sx={{
            minWidth: 0,
            width: '100%',
            px: 0,
            borderRadius: 0,
            color: 'inherit',
            fontSize: { xs: '2.4rem', sm: '3rem' },
            fontWeight: 500,
            lineHeight: 1
          }}
        >
          +
        </Button>
      </Box>
    </Box>
  )
}

export default function PreconLifeBoard({
  table,
  locked,
  clock,
  finished,
  urgent,
  statusLine,
  onDelta,
  onCommanderDelta,
  onReset,
  onLeave
}: {
  table: PreconPublicTable
  locked: boolean
  clock: string
  finished: boolean
  urgent: boolean
  statusLine: string
  onDelta: (seat: number, delta: number) => void
  onCommanderDelta: (seat: number, fromSeat: number, delta: number) => void
  onReset: () => void
  onLeave: () => void
}) {
  const [menuOpen, setMenuOpen] = useState(false)
  const [commanderSeat, setCommanderSeat] = useState<number | null>(null)
  const seats = table.seats.length
  const clockColor = finished ? '#ffd0c8' : urgent ? '#ffe08a' : '#f4f4f4'

  return (
    <Box
      sx={{
        position: 'fixed',
        inset: 0,
        zIndex: 20,
        bgcolor: '#161616',
        display: 'grid',
        gridTemplateColumns: '1fr 1fr',
        gridTemplateRows: seats === 3 ? '1.15fr 1fr' : '1fr 1fr',
        gap: '6px',
        p: '6px'
      }}
    >
      {table.seats.map((seat, seatIndex) => {
        const commanderRole =
          commanderSeat === null
            ? 'life'
            : commanderSeat === seatIndex
              ? 'receiver'
              : 'source'
        const target =
          commanderSeat === null ? null : table.seats[commanderSeat]
        const dealt =
          commanderSeat === null ? 0 : (target?.commanderDamage[seatIndex] ?? 0)
        return (
          <Box
            key={`${seat.name}-${seatIndex}`}
            sx={{
              gridColumn: seats === 3 && seatIndex === 0 ? '1 / -1' : 'auto',
              minHeight: 0,
              height: '100%'
            }}
          >
            <LifeSeat
              name={seat.name}
              life={seat.life}
              color={SEAT_COLORS[seatIndex] ?? '#f0c400'}
              facing={seatFacing(seats, seatIndex)}
              locked={locked}
              commanderRole={commanderRole}
              targetName={target?.name ?? ''}
              commanderDamage={dealt}
              onDelta={delta => onDelta(seatIndex, delta)}
              onCommanderDelta={delta => {
                if (commanderSeat === null) return
                onCommanderDelta(commanderSeat, seatIndex, delta)
              }}
              onOpenCommander={() => setCommanderSeat(seatIndex)}
              onCloseCommander={() => setCommanderSeat(null)}
            />
          </Box>
        )
      })}
      <Box
        sx={{
          position: 'absolute',
          left: '50%',
          top: '50%',
          transform: 'translate(-50%, -50%)',
          display: 'grid',
          justifyItems: 'center',
          gap: 0.75,
          pointerEvents: 'none'
        }}
      >
        <Typography
          sx={{
            px: 1.25,
            py: 0.4,
            borderRadius: 999,
            bgcolor: finished ? '#8f2d22' : '#1c1c1c',
            color: clockColor,
            fontWeight: 800,
            fontSize: '1.05rem',
            lineHeight: 1,
            fontVariantNumeric: 'tabular-nums',
            transform: 'rotate(180deg)'
          }}
        >
          {finished ? 'Tiempo terminado' : clock}
        </Typography>
        <IconButton
          aria-label="Menú de la mesa"
          onClick={() => setMenuOpen(open => !open)}
          sx={{
            pointerEvents: 'auto',
            width: 58,
            height: 58,
            bgcolor: '#1c1c1c',
            color: '#f4f4f4',
            border: '3px solid #f4f4f4',
            borderRadius: '18px',
            '&:hover': { bgcolor: '#2a2a2a' }
          }}
        >
          <Box
            sx={{
              width: 18,
              display: 'grid',
              gap: '4px'
            }}
          >
            <Box sx={{ height: 2, bgcolor: 'currentColor', borderRadius: 1 }} />
            <Box sx={{ height: 2, bgcolor: 'currentColor', borderRadius: 1 }} />
            <Box sx={{ height: 2, bgcolor: 'currentColor', borderRadius: 1 }} />
          </Box>
        </IconButton>
        <Typography
          sx={{
            px: 1.25,
            py: 0.4,
            borderRadius: 999,
            bgcolor: finished ? '#8f2d22' : '#1c1c1c',
            color: clockColor,
            fontWeight: 800,
            fontSize: '1.05rem',
            lineHeight: 1,
            fontVariantNumeric: 'tabular-nums'
          }}
        >
          {finished ? 'Tiempo terminado' : clock}
        </Typography>
      </Box>
      {menuOpen ? (
        <Box
          sx={{
            position: 'absolute',
            left: '50%',
            top: '50%',
            transform: 'translate(-50%, calc(-50% + 52px))',
            width: 'min(86vw, 280px)',
            bgcolor: '#1c1c1c',
            color: '#f4f4f4',
            borderRadius: 3,
            p: 2,
            boxShadow: '0 16px 40px rgba(0,0,0,0.35)'
          }}
        >
          <Stack spacing={1.25}>
            <Typography sx={{ fontWeight: 800 }}>
              Mesa {table.tableIndex + 1}
            </Typography>
            <Typography sx={{ fontWeight: 800, fontSize: '1.6rem' }}>
              {clock}
            </Typography>
            {statusLine ? (
              <Typography variant="body2" sx={{ color: '#c8c8c8' }}>
                {statusLine}
              </Typography>
            ) : null}
            <Typography variant="body2" sx={{ color: '#c8c8c8' }}>
              Desliza la carta de quien recibe el daño. Los demás anotan el daño
              de comandante que le hicieron.
            </Typography>
            {locked ? (
              <Typography variant="body2">
                Esta mesa ya terminó. Las vidas quedan como estaban.
              </Typography>
            ) : (
              <Button
                variant="outlined"
                onClick={() => {
                  onReset()
                  setMenuOpen(false)
                }}
                sx={{ color: '#f4f4f4', borderColor: '#8a8a8a' }}
              >
                Reiniciar vidas a 40
              </Button>
            )}
            <Button
              variant="contained"
              onClick={onLeave}
              sx={{ bgcolor: '#f4f4f4', color: '#1c1c1c' }}
            >
              Cambiar mesa
            </Button>
          </Stack>
        </Box>
      ) : null}
    </Box>
  )
}
