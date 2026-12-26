import { NextRequest, NextResponse } from 'next/server'
import { requireStoreStaffSession } from '@/lib/api-auth'
import { adminWeeklyEventForbiddenResponse } from '@/lib/admin-weekly-event-access'
import {
  applyTournamentImportToEvent,
  readTournamentRoundNum
} from '@/lib/admin-import-tournament'
import connectDB from '@/lib/mongodb'
import { weeklyOfficialByIdForStaffGate } from '@/lib/multitenancy/staff-queries'
import { applyTournamentParticipationAwardsOnEventClose } from '@/lib/contribution-points/tournament-contribution-awards'
import { refreshTournamentDerivedCaches } from '@/lib/tournament-meta-cache'

/**
 * POST — Importación completa desde TDF final: participantes, rondas, standings, estado close.
 */
export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const gate = await requireStoreStaffSession()
    if (!gate.ok) return gate.response

    const { id: eventId } = await context.params
    if (!eventId?.trim()) {
      return NextResponse.json({ error: 'ID inválido' }, { status: 400 })
    }

    let body: unknown
    try {
      body = await request.json()
    } catch {
      return NextResponse.json({ error: 'JSON inválido' }, { status: 400 })
    }

    const rec =
      typeof body === 'object' && body !== null
        ? (body as Record<string, unknown>)
        : {}

    if (!Array.isArray(rec.participants)) {
      return NextResponse.json(
        { error: 'Se requiere participants (array)' },
        { status: 400 }
      )
    }

    if (readTournamentRoundNum(rec.roundNum) === null) {
      return NextResponse.json({ error: 'roundNum inválido' }, { status: 400 })
    }

    await connectDB()

    const doc = await weeklyOfficialByIdForStaffGate(gate, eventId.trim())
    if (!doc) {
      return NextResponse.json({ error: 'No encontrado' }, { status: 404 })
    }
    const forbidden = adminWeeklyEventForbiddenResponse(doc)
    if (forbidden) return forbidden

    const imported = await applyTournamentImportToEvent(
      doc as unknown as Parameters<typeof applyTournamentImportToEvent>[0],
      rec,
      { close: true }
    )
    if ('error' in imported) {
      return NextResponse.json({ error: imported.error }, { status: 400 })
    }

    await applyTournamentParticipationAwardsOnEventClose(
      doc,
      gate.activeStoreOid
    )

    await refreshTournamentDerivedCaches(String(doc._id))

    return NextResponse.json(
      {
        ok: true,
        roundNum: doc.roundNum,
        state: doc.state,
        participantCount: doc.participants.length,
        roundSnapshotsCount: doc.roundSnapshots?.length ?? 0,
        tournamentStandingsCategories: doc.tournamentStandings?.length ?? 0
      },
      { status: 200 }
    )
  } catch (error) {
    console.error('POST /api/admin/events/[id]/full-tournament:', error)
    return NextResponse.json(
      { error: 'Error al importar el torneo' },
      { status: 500 }
    )
  }
}
