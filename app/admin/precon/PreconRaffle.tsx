'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import CasinoOutlined from '@mui/icons-material/CasinoOutlined'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Checkbox from '@mui/material/Checkbox'
import Dialog from '@mui/material/Dialog'
import DialogActions from '@mui/material/DialogActions'
import DialogContent from '@mui/material/DialogContent'
import DialogTitle from '@mui/material/DialogTitle'
import FormControlLabel from '@mui/material/FormControlLabel'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import { alpha, keyframes } from '@mui/material/styles'

const land = keyframes`
  0% { transform: scale(0.92); opacity: 0.4; }
  100% { transform: scale(1); opacity: 1; }
`

const tickName = keyframes`
  0% { transform: translateY(10px); opacity: 0.35; }
  100% { transform: translateY(0); opacity: 1; }
`

type RafflePlayer = {
  index: number
  name: string
}

function pickIndex(count: number): number {
  const values = new Uint32Array(1)
  crypto.getRandomValues(values)
  return (values[0] ?? 0) % count
}

export default function PreconRaffle({ players }: { players: RafflePlayer[] }) {
  const [open, setOpen] = useState(false)
  const [excluded, setExcluded] = useState<number[]>([])
  const [spinning, setSpinning] = useState(false)
  const [shown, setShown] = useState<string | null>(null)
  const [winner, setWinner] = useState<RafflePlayer | null>(null)
  const timer = useRef<number | null>(null)

  const eligible = useMemo(
    () => players.filter(player => !excluded.includes(player.index)),
    [excluded, players]
  )

  const clearTimer = () => {
    if (timer.current !== null) {
      window.clearTimeout(timer.current)
      timer.current = null
    }
  }

  useEffect(() => () => clearTimer(), [])

  const toggle = (index: number) => {
    if (spinning) return
    setWinner(null)
    setShown(null)
    setExcluded(current =>
      current.includes(index)
        ? current.filter(entry => entry !== index)
        : [...current, index]
    )
  }

  const draw = () => {
    if (spinning || eligible.length === 0) return
    clearTimer()
    setSpinning(true)
    setWinner(null)
    const chosen = eligible[pickIndex(eligible.length)]
    if (!chosen) {
      setSpinning(false)
      return
    }
    let step = 0
    const total = 18 + pickIndex(8)
    const tick = () => {
      const face = eligible[step % eligible.length]
      setShown(face?.name ?? null)
      step += 1
      if (step >= total) {
        setShown(chosen.name)
        setWinner(chosen)
        setSpinning(false)
        timer.current = null
        return
      }
      const delay = 70 + step * 12
      timer.current = window.setTimeout(tick, delay)
    }
    tick()
  }

  return (
    <>
      <Button
        variant="outlined"
        startIcon={<CasinoOutlined />}
        onClick={() => setOpen(true)}
      >
        Sorteo
      </Button>
      <Dialog
        open={open}
        onClose={() => {
          if (!spinning) setOpen(false)
        }}
        fullWidth
        maxWidth="sm"
      >
        <DialogTitle>Sorteo</DialogTitle>
        <DialogContent>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
            Deja marcados a quienes entran. Si haces otro sorteo, saca a quien
            ya salió.
          </Typography>
          <Box
            sx={t => ({
              minHeight: 132,
              mb: 2,
              px: 2,
              py: 2.5,
              borderRadius: 3,
              bgcolor: winner
                ? alpha(t.palette.primary.main, 0.1)
                : t.palette.action.hover,
              display: 'grid',
              placeItems: 'center',
              textAlign: 'center',
              overflow: 'hidden'
            })}
          >
            <Typography
              key={`${shown ?? 'idle'}-${spinning ? 'spin' : 'rest'}`}
              sx={{
                fontWeight: 800,
                fontSize: winner ? '2rem' : '1.6rem',
                lineHeight: 1.15,
                animation: winner
                  ? `${land} 280ms ease-out`
                  : spinning
                    ? `${tickName} 90ms ease-out`
                    : 'none'
              }}
            >
              {shown ?? 'Listo para sortear'}
            </Typography>
            {winner ? (
              <Typography
                variant="body2"
                color="text.secondary"
                sx={{ mt: 0.75 }}
              >
                Salió {winner.name}
              </Typography>
            ) : spinning ? (
              <Typography
                variant="body2"
                color="text.secondary"
                sx={{ mt: 0.75 }}
              >
                Sorteando entre {eligible.length}
              </Typography>
            ) : null}
          </Box>
          <Stack spacing={0.25} sx={{ maxHeight: 280, overflow: 'auto' }}>
            {players.map(player => (
              <FormControlLabel
                key={player.index}
                control={
                  <Checkbox
                    checked={!excluded.includes(player.index)}
                    disabled={spinning}
                    onChange={() => toggle(player.index)}
                  />
                }
                label={player.name}
              />
            ))}
          </Stack>
          {eligible.length === 0 ? (
            <Typography variant="body2" color="error" sx={{ mt: 1 }}>
              Marca al menos a una persona para sortear.
            </Typography>
          ) : null}
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2, gap: 1, flexWrap: 'wrap' }}>
          {winner ? (
            <Button
              disabled={spinning || excluded.includes(winner.index)}
              onClick={() => toggle(winner.index)}
            >
              Sacar a {winner.name}
            </Button>
          ) : null}
          <Button disabled={spinning} onClick={() => setOpen(false)}>
            Cerrar
          </Button>
          <Button
            variant="contained"
            disabled={spinning || eligible.length === 0}
            onClick={draw}
          >
            {spinning ? 'Sorteando…' : 'Sortear'}
          </Button>
        </DialogActions>
      </Dialog>
    </>
  )
}
