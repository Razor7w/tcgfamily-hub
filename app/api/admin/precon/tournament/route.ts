import { NextResponse } from 'next/server'
import { requireStoreStaffSession } from '@/lib/api-auth'
import { parsePreconTournament } from '@/lib/precon-tournament'
import {
  findPreconTournament,
  mergePreconAdminSave,
  preconTournamentResponse,
  savePreconTournament
} from '@/lib/precon-tournament-server'

export const runtime = 'nodejs'

export async function GET() {
  const gate = await requireStoreStaffSession()
  if (!gate.ok) return gate.response
  try {
    const doc = await findPreconTournament(gate.activeStoreOid)
    return NextResponse.json(
      { tournament: preconTournamentResponse(doc) },
      { headers: { 'Cache-Control': 'no-store' } }
    )
  } catch {
    return NextResponse.json(
      { error: 'No se pudo cargar el torneo.' },
      { status: 500 }
    )
  }
}

export async function PUT(request: Request) {
  const gate = await requireStoreStaffSession()
  if (!gate.ok) return gate.response
  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json(
      { error: 'No se pudo leer el torneo.' },
      { status: 400 }
    )
  }
  const draft = parsePreconTournament(body)
  if (!Array.isArray((body as { names?: unknown } | null)?.names)) {
    return NextResponse.json(
      { error: 'Faltan los jugadores del torneo.' },
      { status: 400 }
    )
  }
  try {
    const storedDoc = await findPreconTournament(gate.activeStoreOid)
    const stored = preconTournamentResponse(storedDoc)
    const previousRaw = (body as { previous?: unknown } | null)?.previous
    const previous = previousRaw ? parsePreconTournament(previousRaw) : null
    const merged = stored
      ? mergePreconAdminSave(stored, draft, previous)
      : draft
    const doc = await savePreconTournament(gate.activeStoreOid, merged)
    return NextResponse.json(
      { tournament: preconTournamentResponse(doc) },
      { headers: { 'Cache-Control': 'no-store' } }
    )
  } catch {
    return NextResponse.json(
      { error: 'No se pudo guardar el torneo.' },
      { status: 500 }
    )
  }
}
