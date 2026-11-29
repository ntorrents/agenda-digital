import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { DASHBOARD_STAFF_ROLES } from '@/lib/roles'
import {
  buildClassroomPhotoKey,
  buildDailyLogPhotoKey,
  createDailyPhotoPresignedPutUrl,
} from '@/lib/r2'

type PresignBody = {
  kind: 'daily-log' | 'classroom'
  schoolId: string
  dateStr: string
  contentType: string
  ext?: string
  studentId?: string
  classroomId?: string
}

/**
 * Genera URL prefirmada PUT hacia R2 (solo daily-photos).
 * Staff autenticado (admin/teacher). school-documents / school-assets no usan esta ruta.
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
    .select('role, school_id')
    .eq('id', user.id)
    .single()

  if (!profile || !(DASHBOARD_STAFF_ROLES as readonly string[]).includes(profile.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  let body: PresignBody
  try {
    body = (await request.json()) as PresignBody
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
  }

  const { kind, schoolId, dateStr, contentType, studentId, classroomId } = body
  if (!kind || !schoolId || !dateStr || !contentType) {
    return NextResponse.json({ error: 'Missing fields' }, { status: 400 })
  }

  if (profile.school_id && profile.school_id !== schoolId && profile.role !== 'superadmin') {
    return NextResponse.json({ error: 'School mismatch' }, { status: 403 })
  }

  const ext =
    body.ext ||
    (contentType === 'image/webp'
      ? 'webp'
      : contentType === 'image/png'
        ? 'png'
        : contentType === 'image/gif'
          ? 'gif'
          : 'jpg')

  let key: string
  if (kind === 'daily-log') {
    if (!studentId) {
      return NextResponse.json({ error: 'studentId required' }, { status: 400 })
    }
    key = buildDailyLogPhotoKey(schoolId, studentId, dateStr, ext)
  } else if (kind === 'classroom') {
    if (!classroomId) {
      return NextResponse.json({ error: 'classroomId required' }, { status: 400 })
    }
    key = buildClassroomPhotoKey(schoolId, classroomId, dateStr, ext)
  } else {
    return NextResponse.json({ error: 'Invalid kind' }, { status: 400 })
  }

  try {
    const signed = await createDailyPhotoPresignedPutUrl({
      key,
      contentType,
    })
    return NextResponse.json(signed)
  } catch (error) {
    console.error('[r2 presign]', error)
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Presign failed' },
      { status: 500 }
    )
  }
}
