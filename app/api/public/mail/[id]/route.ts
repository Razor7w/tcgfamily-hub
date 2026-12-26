import { NextResponse } from 'next/server'
import mongoose from 'mongoose'
import connectDB from '@/lib/mongodb'
import Mail from '@/models/Mails'
import Store from '@/models/Store'
import StoreBranch from '@/models/StoreBranch'
import { serializePublicMailStatus } from '@/lib/mail-public-status'

export const runtime = 'nodejs'

void Store
void StoreBranch

type Ctx = { params: Promise<{ id: string }> }

function parseMailId(id: string) {
  if (!/^[a-fA-F0-9]{24}$/.test(id)) return null
  try {
    return new mongoose.Types.ObjectId(id)
  } catch {
    return null
  }
}

/** GET /api/public/mail/[id] — estado público de un correo, sin datos personales. */
export async function GET(_request: Request, context: Ctx) {
  try {
    const { id: raw } = await context.params
    const id = typeof raw === 'string' ? raw.trim() : ''
    const mailId = parseMailId(id)
    if (!mailId) {
      return NextResponse.json(
        { error: 'No encontramos ese correo.' },
        { status: 404, headers: { 'Cache-Control': 'no-store' } }
      )
    }

    await connectDB()
    const mail = await Mail.findById(mailId)
      .populate('storeId', 'name')
      .populate('branchId', 'name')
      .lean()

    if (!mail || Array.isArray(mail)) {
      return NextResponse.json(
        { error: 'No encontramos ese correo.' },
        { status: 404, headers: { 'Cache-Control': 'no-store' } }
      )
    }

    return NextResponse.json(
      { mail: serializePublicMailStatus(mail) },
      { headers: { 'Cache-Control': 'no-store' } }
    )
  } catch (e) {
    console.error('GET /api/public/mail/[id]:', e)
    return NextResponse.json(
      { error: 'No se pudo leer el estado del correo.' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    )
  }
}
