import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { DASHBOARD_STAFF_ROLES } from '@/lib/roles'
import { deleteDailyPhotoFromR2, isDailyPhotoUrl } from '@/lib/r2'

/**
 * Borra un objeto de daily-photos en R2 (staff autenticado).
 * Usado al descartar previews pendientes o al eliminar fotos de agenda/aula.
 */
export async function POST(request: Request) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const { data: profile } = await supabase
    .from('profiles')
    .select('role')
    .eq('id', user.id)
    .single()

  if (!profile || !(DASHBOARD_STAFF_ROLES as readonly string[]).includes(profile.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  let body: { url?: string }
  try {
    body = (await request.json()) as { url?: string }
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
  }

  const url = body.url?.trim()
  if (!url || !isDailyPhotoUrl(url)) {
    return NextResponse.json({ error: 'Invalid photo url' }, { status: 400 })
  }

  try {
    await deleteDailyPhotoFromR2(url)
    return NextResponse.json({ success: true })
  } catch (error) {
    console.error('[r2 delete]', error)
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Delete failed' },
      { status: 500 }
    )
  }
}
