'use client'

import { useEffect, useState } from 'react'
import {
  Alert,
  Box,
  Chip,
  CircularProgress,
  Container,
  Paper,
  Stack,
  Typography
} from '@mui/material'
import { alpha } from '@mui/material/styles'
import Header from '@/components/Header'
import BrandLogo from '@/components/brand/BrandLogo'
import CopyMailWhatsAppButton from '@/components/mails/CopyMailWhatsAppButton'
import type { PublicMailStatus } from '@/lib/mail-public-status'

function formatWhen(iso: string | null): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  return d.toLocaleString('es-CL', {
    timeZone: 'America/Santiago',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  })
}

export default function PublicMailStatusClient({ mailId }: { mailId: string }) {
  const [mail, setMail] = useState<PublicMailStatus | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      setLoading(true)
      setError(null)
      try {
        const res = await fetch(
          `/api/public/mail/${encodeURIComponent(mailId)}`,
          { cache: 'no-store' }
        )
        const data = await res.json().catch(() => ({}))
        if (cancelled) return
        if (!res.ok) {
          setMail(null)
          setError(
            typeof data.error === 'string'
              ? data.error
              : 'No encontramos ese correo.'
          )
          return
        }
        setMail(data.mail as PublicMailStatus)
      } catch {
        if (!cancelled) {
          setMail(null)
          setError('No se pudo leer el estado del correo.')
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [mailId])

  return (
    <Box
      sx={t => ({
        minHeight: '100dvh',
        bgcolor: 'background.default',
        background: `linear-gradient(165deg, ${alpha(t.palette.primary.main, 0.07)} 0%, ${t.palette.background.default} 42%)`
      })}
    >
      <Header />
      <Container
        maxWidth="sm"
        sx={{ py: { xs: 3, sm: 5 }, px: { xs: 2, sm: 3 } }}
      >
        <Stack spacing={2} alignItems="center" sx={{ mb: 3 }}>
          <BrandLogo variant="wordmark" size="md" href="/" />
          <Typography
            variant="h4"
            component="h1"
            sx={{ fontWeight: 800, textAlign: 'center' }}
          >
            Estado del correo
          </Typography>
        </Stack>

        <Paper
          elevation={0}
          sx={{
            p: { xs: 2.5, sm: 3.5 },
            borderRadius: 3,
            border: 1,
            borderColor: 'divider'
          }}
        >
          {loading ? (
            <Stack alignItems="center" sx={{ py: 4 }}>
              <CircularProgress size={28} />
            </Stack>
          ) : error || !mail ? (
            <Alert severity="warning">
              {error || 'No encontramos ese correo.'}
            </Alert>
          ) : (
            <Stack spacing={2}>
              <Stack
                direction="row"
                justifyContent="space-between"
                alignItems="center"
                gap={1}
                flexWrap="wrap"
              >
                <Chip
                  label={mail.statusLabel}
                  color={mail.statusColor}
                  sx={{ fontWeight: 700 }}
                />
                {mail.storeName ? (
                  <Typography variant="body2" color="text.secondary">
                    {mail.storeName}
                  </Typography>
                ) : null}
              </Stack>

              <Box>
                <Typography
                  variant="caption"
                  color="text.secondary"
                  sx={{ fontWeight: 700, letterSpacing: '0.06em' }}
                >
                  CÓDIGO
                </Typography>
                <Typography
                  sx={{
                    fontWeight: 800,
                    fontFamily:
                      'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
                    fontSize: { xs: '1.35rem', sm: '1.6rem' },
                    wordBreak: 'break-all'
                  }}
                >
                  {mail.code || 'Sin código'}
                </Typography>
              </Box>

              {mail.branchName ? (
                <Box>
                  <Typography variant="caption" color="text.secondary">
                    Sucursal
                  </Typography>
                  <Typography sx={{ fontWeight: 700 }}>
                    {mail.branchName}
                  </Typography>
                </Box>
              ) : null}

              {mail.transferRoute ? (
                <Box>
                  <Typography variant="caption" color="text.secondary">
                    Traslado
                  </Typography>
                  <Typography sx={{ fontWeight: 700 }}>
                    {mail.transferRoute}
                  </Typography>
                </Box>
              ) : null}

              <Box>
                <Typography variant="caption" color="text.secondary">
                  Registrado
                </Typography>
                <Typography>{formatWhen(mail.createdAt)}</Typography>
              </Box>

              <Box>
                <Typography variant="caption" color="text.secondary">
                  Última actualización
                </Typography>
                <Typography>{formatWhen(mail.statusUpdatedAt)}</Typography>
              </Box>

              <CopyMailWhatsAppButton
                mailId={mail.id}
                code={mail.code}
                statusLabel={mail.statusLabel}
                storeName={mail.storeName}
                fullWidth
                size="medium"
              />
            </Stack>
          )}
        </Paper>
      </Container>
    </Box>
  )
}
