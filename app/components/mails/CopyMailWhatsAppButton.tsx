'use client'

import { useState } from 'react'
import Button from '@mui/material/Button'
import IconButton from '@mui/material/IconButton'
import Tooltip from '@mui/material/Tooltip'
import WhatsAppIcon from '@mui/icons-material/WhatsApp'
import { buildMailWhatsAppMessage } from '@/lib/mail-public-status'

export type CopyMailWhatsAppButtonProps = {
  mailId: string
  code?: string | null
  statusLabel?: string | null
  storeName?: string | null
  variant?: 'button' | 'icon'
  fullWidth?: boolean
  size?: 'small' | 'medium'
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    const area = document.createElement('textarea')
    area.value = text
    area.setAttribute('readonly', '')
    area.style.position = 'fixed'
    area.style.left = '-9999px'
    document.body.appendChild(area)
    area.select()
    let ok = false
    try {
      ok = document.execCommand('copy')
    } catch {
      ok = false
    }
    document.body.removeChild(area)
    return ok
  }
}

export default function CopyMailWhatsAppButton({
  mailId,
  code,
  statusLabel,
  storeName,
  variant = 'button',
  fullWidth = false,
  size = 'small'
}: CopyMailWhatsAppButtonProps) {
  const [copied, setCopied] = useState(false)
  const [failed, setFailed] = useState(false)

  const handleCopy = async () => {
    const origin =
      typeof window !== 'undefined' ? window.location.origin : undefined
    const message = buildMailWhatsAppMessage({
      mailId,
      code,
      statusLabel,
      storeName,
      origin
    })
    const copiedOk = await copyText(message)
    if (copiedOk) {
      setFailed(false)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
      return
    }
    window.open(
      `https://wa.me/?text=${encodeURIComponent(message)}`,
      '_blank',
      'noopener,noreferrer'
    )
    setCopied(false)
    setFailed(true)
    window.setTimeout(() => setFailed(false), 2500)
  }

  const label = failed
    ? 'No se pudo copiar'
    : copied
      ? 'Mensaje copiado'
      : 'Copiar mensaje para WhatsApp'

  if (variant === 'icon') {
    return (
      <Tooltip title={label}>
        <IconButton
          size={size}
          color="primary"
          aria-label={label}
          onClick={() => void handleCopy()}
        >
          <WhatsAppIcon fontSize="small" />
        </IconButton>
      </Tooltip>
    )
  }

  return (
    <Button
      variant="outlined"
      size={size}
      fullWidth={fullWidth}
      startIcon={<WhatsAppIcon />}
      onClick={() => void handleCopy()}
    >
      {copied
        ? 'Mensaje copiado'
        : failed
          ? 'No se pudo copiar'
          : 'Copiar mensaje'}
    </Button>
  )
}
