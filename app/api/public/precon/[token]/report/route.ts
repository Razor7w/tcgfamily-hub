import { NextResponse } from 'next/server'
import { findPreconTimerByToken } from '@/lib/precon-timer-server'
import { reportPreconTable } from '@/lib/precon-tournament-server'

export const runtime = 'nodejs'

type Ctx = { params: Promise<{ token: string }> }

export async function POST(request: Request, context: Ctx) {
  const { token: raw } = await context.params
  const token = typeof raw === 'string' ? raw.trim().toLowerCase() : ''
  let body: { round?: unknown; tableIndex?: unknown; points?: unknown } | null
  try {
    body = (await request.json()) as {
      round?: unknown
      tableIndex?: unknown
      points?: unknown
    }
  } catch {
    body = null
  }
  try {
    const timer = await findPreconTimerByToken(token)
    if (!timer) {
      return NextResponse.json(
        { error: 'Este enlace no existe.' },
        { status: 404, headers: { 'Cache-Control': 'no-store' } }
      )
    }
    const result = await reportPreconTable(timer.storeId, body ?? {})
    if ('error' in result) {
      return NextResponse.json(
        { error: result.error },
        { status: result.status, headers: { 'Cache-Control': 'no-store' } }
      )
    }
    return NextResponse.json(result, {
      headers: { 'Cache-Control': 'no-store' }
    })
  } catch {
    return NextResponse.json(
      { error: 'No se pudo guardar el resultado.' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    )
  }
}
