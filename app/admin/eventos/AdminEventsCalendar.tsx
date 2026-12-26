'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import IconButton from '@mui/material/IconButton'
import Paper from '@mui/material/Paper'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import { alpha, type Theme } from '@mui/material/styles'
import { ChevronLeft, ChevronRight } from '@mui/icons-material'
import type { AdminWeeklyEvent } from '@/hooks/useWeeklyEvents'
import { localDayKey, startOfWeekMonday } from '@/components/events/weekUtils'

const WEEKDAYS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom']

function startOfMonth(from: Date): Date {
  return new Date(from.getFullYear(), from.getMonth(), 1)
}

function addMonths(from: Date, delta: number): Date {
  return new Date(from.getFullYear(), from.getMonth() + delta, 1)
}

function monthGridDays(month: Date): Date[] {
  const start = startOfWeekMonday(startOfMonth(month))
  return Array.from({ length: 42 }, (_, index) => {
    const day = new Date(start)
    day.setDate(start.getDate() + index)
    return day
  })
}

function monthLabel(month: Date): string {
  const label = month.toLocaleDateString('es-CL', {
    month: 'long',
    year: 'numeric'
  })
  return label.charAt(0).toUpperCase() + label.slice(1)
}

export default function AdminEventsCalendar({
  events,
  onEdit,
  onDelete
}: {
  events: AdminWeeklyEvent[]
  onEdit: (event: AdminWeeklyEvent) => void
  onDelete: (event: AdminWeeklyEvent) => void
}) {
  const [month, setMonth] = useState(() => startOfMonth(new Date()))
  const [selectedKey, setSelectedKey] = useState(() => localDayKey(new Date()))

  const eventsByDay = useMemo(() => {
    const map = new Map<string, AdminWeeklyEvent[]>()
    for (const event of events) {
      const key = localDayKey(new Date(event.startsAt))
      const list = map.get(key) ?? []
      list.push(event)
      map.set(key, list)
    }
    return map
  }, [events])

  const days = useMemo(() => monthGridDays(month), [month])
  const selectedEvents = eventsByDay.get(selectedKey) ?? []
  const todayKey = localDayKey(new Date())

  return (
    <Stack spacing={2}>
      <Paper
        elevation={0}
        sx={{
          borderRadius: 4,
          border: '1px solid',
          borderColor: (t: Theme) => alpha(t.palette.text.primary, 0.08),
          overflow: 'hidden',
          bgcolor: 'background.paper'
        }}
      >
        <Stack
          direction="row"
          alignItems="center"
          justifyContent="space-between"
          sx={{ px: { xs: 1.5, sm: 2 }, py: 1.5 }}
        >
          <IconButton
            aria-label="Mes anterior"
            onClick={() => setMonth(current => addMonths(current, -1))}
          >
            <ChevronLeft />
          </IconButton>
          <Stack alignItems="center" spacing={0.25}>
            <Typography fontWeight={800}>{monthLabel(month)}</Typography>
            <Button
              size="small"
              onClick={() => {
                const now = new Date()
                setMonth(startOfMonth(now))
                setSelectedKey(localDayKey(now))
              }}
              sx={{ fontWeight: 600, textTransform: 'none' }}
            >
              Hoy
            </Button>
          </Stack>
          <IconButton
            aria-label="Mes siguiente"
            onClick={() => setMonth(current => addMonths(current, 1))}
          >
            <ChevronRight />
          </IconButton>
        </Stack>

        <Box
          sx={{
            display: 'grid',
            gridTemplateColumns: 'repeat(7, minmax(0, 1fr))',
            borderTop: '1px solid',
            borderColor: (t: Theme) => alpha(t.palette.text.primary, 0.08)
          }}
        >
          {WEEKDAYS.map(day => (
            <Typography
              key={day}
              variant="caption"
              color="text.secondary"
              sx={{
                py: 1,
                textAlign: 'center',
                fontWeight: 800,
                letterSpacing: '0.06em'
              }}
            >
              {day}
            </Typography>
          ))}
          {days.map(day => {
            const key = localDayKey(day)
            const inMonth = day.getMonth() === month.getMonth()
            const dayEvents = eventsByDay.get(key) ?? []
            const selected = key === selectedKey
            return (
              <Box
                key={key}
                component="button"
                type="button"
                onClick={() => setSelectedKey(key)}
                sx={{
                  minHeight: { xs: 72, sm: 108 },
                  p: { xs: 0.5, sm: 0.75 },
                  border: 0,
                  borderTop: '1px solid',
                  borderRight: '1px solid',
                  borderColor: (t: Theme) =>
                    alpha(t.palette.text.primary, 0.08),
                  bgcolor: selected
                    ? (t: Theme) => alpha(t.palette.primary.main, 0.1)
                    : 'transparent',
                  color: inMonth ? 'text.primary' : 'text.disabled',
                  textAlign: 'left',
                  cursor: 'pointer',
                  '&:hover': {
                    bgcolor: (t: Theme) => alpha(t.palette.primary.main, 0.06)
                  }
                }}
              >
                <Typography
                  variant="caption"
                  sx={{
                    fontWeight: key === todayKey ? 800 : 600,
                    color:
                      key === todayKey
                        ? 'primary.main'
                        : inMonth
                          ? 'text.primary'
                          : 'text.disabled'
                  }}
                >
                  {day.getDate()}
                </Typography>
                <Stack spacing={0.35} sx={{ mt: 0.5 }}>
                  {dayEvents.slice(0, 2).map(event => (
                    <Typography
                      key={event._id}
                      variant="caption"
                      noWrap
                      sx={{
                        display: { xs: 'none', sm: 'block' },
                        px: 0.5,
                        borderRadius: 0.75,
                        bgcolor: (t: Theme) =>
                          alpha(t.palette.primary.main, 0.12),
                        fontWeight: 600
                      }}
                    >
                      {event.title}
                    </Typography>
                  ))}
                  {dayEvents.length > 0 ? (
                    <Typography
                      variant="caption"
                      sx={{
                        display: { xs: 'block', sm: 'none' },
                        fontWeight: 700,
                        color: 'primary.main'
                      }}
                    >
                      {dayEvents.length}
                    </Typography>
                  ) : null}
                  {dayEvents.length > 2 ? (
                    <Typography
                      variant="caption"
                      color="text.secondary"
                      sx={{ display: { xs: 'none', sm: 'block' } }}
                    >
                      +{dayEvents.length - 2}
                    </Typography>
                  ) : null}
                </Stack>
              </Box>
            )
          })}
        </Box>
      </Paper>

      <Paper
        elevation={0}
        sx={{
          borderRadius: 4,
          border: '1px solid',
          borderColor: (t: Theme) => alpha(t.palette.text.primary, 0.08),
          p: { xs: 2, sm: 2.5 }
        }}
      >
        <Typography fontWeight={800} sx={{ mb: 1.5 }}>
          {selectedEvents.length === 0
            ? 'No hay eventos este día'
            : `${selectedEvents.length} evento${
                selectedEvents.length === 1 ? '' : 's'
              } este día`}
        </Typography>
        <Stack spacing={1.25}>
          {selectedEvents.map(event => (
            <Stack
              key={event._id}
              direction={{ xs: 'column', sm: 'row' }}
              spacing={1}
              alignItems={{ sm: 'center' }}
              justifyContent="space-between"
            >
              <Box sx={{ minWidth: 0 }}>
                <Typography fontWeight={700}>{event.title}</Typography>
                <Typography variant="body2" color="text.secondary">
                  {new Date(event.startsAt).toLocaleTimeString('es-CL', {
                    hour: '2-digit',
                    minute: '2-digit'
                  })}
                </Typography>
              </Box>
              <Stack direction="row" spacing={1}>
                <Button
                  component={Link}
                  href={`/admin/eventos/${event._id}`}
                  size="small"
                  variant="outlined"
                  sx={{ fontWeight: 600 }}
                >
                  Abrir detalle
                </Button>
                <Button
                  size="small"
                  onClick={() => onEdit(event)}
                  sx={{ fontWeight: 600 }}
                >
                  Editar
                </Button>
                <Button
                  size="small"
                  color="error"
                  onClick={() => onDelete(event)}
                  sx={{ fontWeight: 600 }}
                >
                  Eliminar
                </Button>
              </Stack>
            </Stack>
          ))}
        </Stack>
      </Paper>
    </Stack>
  )
}
