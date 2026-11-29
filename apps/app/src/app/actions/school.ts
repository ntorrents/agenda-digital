'use server'

import { createClient } from '@/lib/supabase/server'
import {
  getCachedSchoolBrand,
  schoolBrandTag,
  schoolSettingsTag,
} from '@/lib/cache/school-data'
import { logAuditError } from '@/lib/audit-log'
import { revalidatePath, updateTag } from 'next/cache'
import { ASSETS_BUCKET } from '@/lib/storage'

/**
 * Nombre + logo del centro de la sesión (unstable_cache 24h).
 * Solo devuelve brand si schoolId pertenece al usuario autenticado.
 */
export async function getSchoolBrandCached(schoolId: string) {
  if (!schoolId) return null
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return null

  const { data: profile } = await supabase
    .from('profiles')
    .select('school_id')
    .eq('id', user.id)
    .maybeSingle()

  if (!profile?.school_id || profile.school_id !== schoolId) return null
  return getCachedSchoolBrand(schoolId)
}

export async function updateSchoolSettings(formData: FormData) {
  let actorId: string | null = null
  let schoolId: string | null = null

  try {
    const supabase = await createClient()
    const {
      data: { user },
    } = await supabase.auth.getUser()

    if (!user) throw new Error('Not authenticated')
    actorId = user.id

    const { data: profile } = await supabase
      .from('profiles')
      .select('school_id, role')
      .eq('id', user.id)
      .single()

    if (!profile) throw new Error('No profile')
    if (profile.role !== 'admin') throw new Error('Unauthorized. Admin access required.')
    schoolId = profile.school_id

    const settingsJsonStr = formData.get('settings') as string
    const cif = (formData.get('cif') as string) || null
    const contact_email = (formData.get('contact_email') as string) || null
    const phone = (formData.get('phone') as string)?.trim() || null
    const name = formData.get('name') as string
    const address = (formData.get('address') as string) || null
    const logoFile = formData.get('logo') as File | null

    let settings = {}

    try {
      settings = JSON.parse(settingsJsonStr)
    } catch {
      throw new Error('Invalid settings JSON format')
    }

    let logoUrl = undefined

    if (logoFile && logoFile.size > 0) {
      const fileExt = logoFile.name.split('.').pop()
      const fileName = `${profile.school_id}-${Date.now()}.${fileExt}`

      const { error: uploadError } = await supabase.storage
        .from(ASSETS_BUCKET)
        .upload(fileName, logoFile, { upsert: true })

      if (uploadError) throw new Error('Error pujant el logotip')

      const {
        data: { publicUrl },
      } = supabase.storage.from(ASSETS_BUCKET).getPublicUrl(fileName)

      logoUrl = publicUrl
    }

    const updateData: Record<string, unknown> = {
      settings,
      cif,
      contact_email,
      phone,
      name,
      address,
    }
    if (logoUrl) updateData.logo_url = logoUrl

    const { error } = await supabase
      .from('schools')
      .update(updateData)
      .eq('id', profile.school_id)

    if (error) throw new Error(error.message)

    revalidatePath('/dashboard/config/centro')
    revalidatePath('/mi-hijo', 'layout')
    revalidatePath('/mi-hijo/ayuda')
    updateTag(schoolSettingsTag(profile.school_id))
    updateTag(schoolBrandTag(profile.school_id))
    return { success: true }
  } catch (e) {
    await logAuditError({
      action: 'error.school_settings',
      entityType: 'school',
      error: e,
      actorId,
      schoolId,
    })
    throw e
  }
}
