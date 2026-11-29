/**
 * Pujada directa del navegador a R2 (daily-photos) via URL prefirmada.
 * school-documents / school-assets NO usen aquesta funció.
 */

export type DailyPhotoUploadKind = 'daily-log' | 'classroom'

export type DailyPhotoUploadMeta = {
  kind: DailyPhotoUploadKind
  schoolId: string
  dateStr: string
  studentId?: string
  classroomId?: string
}

export async function uploadDailyPhotoDirectToR2(
  file: File,
  meta: DailyPhotoUploadMeta
): Promise<string> {
  const ext = file.name.split('.').pop() || (file.type === 'image/webp' ? 'webp' : 'jpg')

  const presignRes = await fetch('/api/r2/daily-photos/presign', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      kind: meta.kind,
      schoolId: meta.schoolId,
      dateStr: meta.dateStr,
      contentType: file.type || 'image/jpeg',
      ext,
      studentId: meta.studentId,
      classroomId: meta.classroomId,
    }),
  })

  if (!presignRes.ok) {
    const detail = await presignRes.text().catch(() => '')
    throw new Error(`No s'ha pogut obtenir URL de pujada (${presignRes.status}): ${detail}`)
  }

  const { uploadUrl, publicUrl } = (await presignRes.json()) as {
    uploadUrl: string
    publicUrl: string
    key: string
  }

  const putRes = await fetch(uploadUrl, {
    method: 'PUT',
    headers: {
      'Content-Type': file.type || 'application/octet-stream',
    },
    body: file,
  })

  if (!putRes.ok) {
    throw new Error(`Error pujant a R2 (${putRes.status})`)
  }

  return publicUrl
}

export async function uploadDailyPhotosDirectToR2(
  files: File[],
  meta: DailyPhotoUploadMeta
): Promise<string[]> {
  const urls: string[] = []
  for (const file of files) {
    urls.push(await uploadDailyPhotoDirectToR2(file, meta))
  }
  return urls
}

/** Best-effort: borra de R2 una foto pendiente descartada en el cliente. */
export async function deleteDailyPhotoDirectFromR2(url: string): Promise<void> {
  try {
    await fetch('/api/r2/daily-photos/delete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url }),
    })
  } catch (error) {
    console.warn('[r2] delete pendiente falló', error)
  }
}
