import type { Metadata } from 'next'
import { buildPageMetadata } from '@/lib/site-metadata'
import PublicMailStatusClient from './PublicMailStatusClient'

type PageProps = {
  params: Promise<{ id: string }>
}

export async function generateMetadata({
  params
}: PageProps): Promise<Metadata> {
  const { id } = await params
  return buildPageMetadata({
    title: 'Estado del correo',
    description: 'Consulta el estado de un correo con su enlace.',
    path: `/correo/${id}`,
    noIndex: true
  })
}

export default async function PublicMailStatusPage({ params }: PageProps) {
  const { id: raw } = await params
  const mailId = typeof raw === 'string' ? raw.trim() : ''
  return <PublicMailStatusClient mailId={mailId} />
}
