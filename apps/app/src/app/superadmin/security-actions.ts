'use server'

import { revalidatePath } from 'next/cache'
import { requireSuperadmin } from '@/lib/superadmin-auth'
import { unlockLoginAccount } from '@/lib/login-security'
import { normalizeEmail } from '@/lib/auth-email'
import { logAudit } from '@/lib/audit-log'
import { sendAccessEmail } from '@/lib/email'
import { DEFAULT_STAFF_PASSWORD } from '@/lib/superadmin-constants'

export async function unlockLoginSecurityAction(emailRaw: string) {
  const { actorId } = await requireSuperadmin()
  const email = normalizeEmail(emailRaw)
  if (!email) return { error: 'Email no vàlid' }

  await unlockLoginAccount(email)

  await logAudit({
    actorId,
    action: 'auth.unlock',
    entityType: 'login_security',
    payload: { email },
    severity: 'WARN',
  })

  revalidatePath('/superadmin/seguretat')
  return { success: true }
}

/** Reseteja password temporal + force_password_reset i opcionalment envia correu. */
export async function resetUserPasswordAction(input: {
  userId: string
  sendEmail?: boolean
}) {
  const { admin, actorId } = await requireSuperadmin()

  const { data: profile, error } = await admin
    .from('profiles')
    .select('id, email, full_name, role, school_id')
    .eq('id', input.userId)
    .maybeSingle()

  if (error || !profile) return { error: 'Usuari no trobat' }
  if (!profile.email) return { error: 'Sense correu' }

  const tempPassword =
    profile.role === 'guardian'
      ? Math.random().toString(36).slice(-10)
      : DEFAULT_STAFF_PASSWORD

  const { error: authError } = await admin.auth.admin.updateUserById(profile.id, {
    password: tempPassword,
  })
  if (authError) return { error: authError.message }

  await admin
    .from('profiles')
    .update({ force_password_reset: true })
    .eq('id', profile.id)

  await unlockLoginAccount(profile.email)

  if (input.sendEmail) {
    try {
      await sendAccessEmail({
        to: profile.email,
        fullName: profile.full_name || '',
        tempPassword,
        role: profile.role,
      })
    } catch (e) {
      return {
        error: e instanceof Error ? e.message : 'Password canviada però el correu ha fallat',
        tempPassword,
      }
    }
  }

  await logAudit({
    actorId,
    action: 'auth.password_reset_admin',
    entityType: 'profile',
    entityId: profile.id,
    schoolId: profile.school_id,
    payload: { email: profile.email, sentEmail: Boolean(input.sendEmail) },
    severity: 'WARN',
  })

  revalidatePath('/superadmin/seguretat')
  revalidatePath('/superadmin/families')
  return { success: true, tempPassword: input.sendEmail ? undefined : tempPassword }
}
