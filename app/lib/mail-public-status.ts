import { getMailStatusChip, mailLastStatusUpdateAt } from '@/lib/mail-status'
import {
  mailTransferRouteLabel,
  type MailTransferView
} from '@/lib/mail-store-transfer'

export type PublicMailStatus = {
  id: string
  code: string
  storeName: string
  statusLabel: string
  statusColor: 'default' | 'warning' | 'success' | 'info'
  branchName: string
  transferRoute: string
  createdAt: string | null
  statusUpdatedAt: string | null
  isRecived: boolean
  isRecivedInStore: boolean
}

export function mailPublicPath(mailId: string): string {
  return `/correo/${encodeURIComponent(mailId.trim())}`
}

export function mailPublicUrl(mailId: string, origin?: string): string {
  const path = mailPublicPath(mailId)
  const base = (origin ?? '').replace(/\/$/, '')
  return base ? `${base}${path}` : path
}

export function buildMailWhatsAppMessage(options: {
  mailId: string
  code?: string | null
  statusLabel?: string | null
  storeName?: string | null
  origin?: string
}): string {
  const code = options.code?.trim()
  const store = options.storeName?.trim()
  const status = options.statusLabel?.trim()
  const lines = [
    store
      ? `Hola, te dejé un correo en ${store}.`
      : 'Hola, te dejé un correo en la tienda.'
  ]
  if (code) lines.push(`Código: ${code}`)
  if (status) lines.push(`Estado: ${status}`)
  lines.push(
    `Puedes ver el estado aquí: ${mailPublicUrl(options.mailId, options.origin)}`
  )
  return lines.join('\n')
}

function isoOrNull(value: unknown): string | null {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString()
  }
  if (typeof value === 'string' && value.trim()) return value
  return null
}

function branchNameFromRef(branch: unknown): string {
  if (!branch || typeof branch !== 'object') return ''
  const name = (branch as { name?: unknown }).name
  return typeof name === 'string' ? name.trim() : ''
}

function storeNameFromRef(store: unknown): string {
  if (!store || typeof store !== 'object') return ''
  const name = (store as { name?: unknown }).name
  return typeof name === 'string' ? name.trim() : ''
}

export function serializePublicMailStatus(mail: {
  _id: unknown
  code?: unknown
  storeId?: unknown
  branchId?: unknown
  isRecived?: boolean
  isRecivedInStore?: boolean
  createdAt?: unknown
  statusUpdatedAt?: unknown
  updatedAt?: unknown
  receivedInStoreAt?: unknown
  transfer?: {
    status?: string | null
    originBranchName?: string | null
    destinationBranchName?: string | null
    destinationBranchId?: unknown
    receivedAtDestinationAt?: unknown
  } | null
}): PublicMailStatus {
  const transfer: MailTransferView | null = mail.transfer
    ? {
        status: mail.transfer.status ?? undefined,
        originBranchName: mail.transfer.originBranchName ?? undefined,
        destinationBranchName: mail.transfer.destinationBranchName ?? undefined,
        destinationBranchId:
          mail.transfer.destinationBranchId != null
            ? String(mail.transfer.destinationBranchId)
            : undefined,
        receivedAtDestinationAt:
          mail.transfer.receivedAtDestinationAt instanceof Date ||
          typeof mail.transfer.receivedAtDestinationAt === 'string'
            ? mail.transfer.receivedAtDestinationAt
            : null
      }
    : null
  const chip = getMailStatusChip({
    isRecived: mail.isRecived,
    isRecivedInStore: mail.isRecivedInStore,
    transfer
  })
  const dest = transfer?.destinationBranchName?.trim() || ''
  const originBranch = branchNameFromRef(mail.branchId)
  const currentBranch =
    transfer?.status === 'received' && dest ? dest : originBranch

  return {
    id: String(mail._id),
    code: typeof mail.code === 'string' ? mail.code.trim() : '',
    storeName: storeNameFromRef(mail.storeId),
    statusLabel: chip.label,
    statusColor: chip.color,
    branchName: currentBranch,
    transferRoute: mailTransferRouteLabel(transfer),
    createdAt: isoOrNull(mail.createdAt),
    statusUpdatedAt: isoOrNull(
      mailLastStatusUpdateAt({
        createdAt: mail.createdAt as string | Date | null | undefined,
        updatedAt: mail.updatedAt as string | Date | null | undefined,
        statusUpdatedAt: mail.statusUpdatedAt as
          | string
          | Date
          | null
          | undefined,
        isRecived: mail.isRecived,
        isRecivedInStore: mail.isRecivedInStore,
        receivedInStoreAt: mail.receivedInStoreAt as
          | string
          | Date
          | null
          | undefined,
        transfer
      })
    ),
    isRecived: Boolean(mail.isRecived),
    isRecivedInStore: Boolean(mail.isRecivedInStore)
  }
}
