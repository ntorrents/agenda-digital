'use client'

import { useState, useTransition } from 'react'
import {
  resetUserPasswordAction,
  unlockLoginSecurityAction,
} from '@/app/superadmin/security-actions'
import { SaBadge, SaButton, SaMessage, SaPanel, SaPanelHeader, SaTable } from '@/components/superadmin/sa-ui'

type Props = {
  locks: Array<{
    email_normalized: string
    fail_count: number
    locked_at: string | null
    cooldown_until: string | null
    last_ip: string | null
    last_attempt_at: string | null
  }>
  pendingReset: Array<{
    id: string
    email: string | null
    full_name: string | null
    role: string
    schools: { name?: string } | null
  }>
  suspiciousEmails: Array<{ email: string; count: number; knownUser: boolean }>
  familyFails: Array<{ email: string; count: number }>
  topIps: Array<{ ip: string; count: number }>
}

export function SecurityPanelClient({
  locks,
  pendingReset,
  suspiciousEmails,
  familyFails,
  topIps,
}: Props) {
  const [msg, setMsg] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [pending, start] = useTransition()

  return (
    <div className="space-y-4">
      {msg ? <SaMessage type="ok">{msg}</SaMessage> : null}
      {err ? <SaMessage type="err">{err}</SaMessage> : null}

      <div className="grid lg:grid-cols-2 gap-4">
        <SaPanel>
          <SaPanelHeader
            title="Comptes bloquejats / cooldown"
            subtitle="Desbloqueja després de verificar amb l’escola"
          />
          <SaTable>
            <thead>
              <tr className="text-[10px] uppercase tracking-wider text-slate-500 border-b border-white/5">
                <th className="px-4 py-2 font-semibold">Email</th>
                <th className="px-4 py-2 font-semibold">Fails</th>
                <th className="px-4 py-2 font-semibold">Estat</th>
                <th className="px-4 py-2 font-semibold" />
              </tr>
            </thead>
            <tbody>
              {locks.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-4 py-6 text-slate-500 text-xs">
                    Cap bloqueig actiu.
                  </td>
                </tr>
              ) : (
                locks.slice(0, 40).map((row) => (
                  <tr key={row.email_normalized} className="border-b border-white/5 text-xs">
                    <td className="px-4 py-2.5 text-slate-200 break-all">{row.email_normalized}</td>
                    <td className="px-4 py-2.5 tabular-nums">{row.fail_count}</td>
                    <td className="px-4 py-2.5">
                      {row.locked_at ? (
                        <SaBadge tone="danger">Bloquejat</SaBadge>
                      ) : row.cooldown_until && new Date(row.cooldown_until) > new Date() ? (
                        <SaBadge tone="warn">Cooldown</SaBadge>
                      ) : (
                        <SaBadge>Actiu</SaBadge>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <SaButton
                        variant="secondary"
                        disabled={pending}
                        onClick={() =>
                          start(async () => {
                            setErr(null)
                            setMsg(null)
                            const r = await unlockLoginSecurityAction(row.email_normalized)
                            if (r.error) setErr(r.error)
                            else setMsg(`Desbloquejat: ${row.email_normalized}`)
                          })
                        }
                      >
                        Desbloquejar
                      </SaButton>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </SaTable>
        </SaPanel>

        <SaPanel>
          <SaPanelHeader
            title="Password pendent de canviar"
            subtitle="force_password_reset = true (primer accés no completat)"
          />
          <SaTable>
            <thead>
              <tr className="text-[10px] uppercase tracking-wider text-slate-500 border-b border-white/5">
                <th className="px-4 py-2 font-semibold">Usuari</th>
                <th className="px-4 py-2 font-semibold">Rol</th>
                <th className="px-4 py-2 font-semibold" />
              </tr>
            </thead>
            <tbody>
              {pendingReset.length === 0 ? (
                <tr>
                  <td colSpan={3} className="px-4 py-6 text-slate-500 text-xs">
                    Ningú amb password temporal pendent.
                  </td>
                </tr>
              ) : (
                pendingReset.map((u) => (
                  <tr key={u.id} className="border-b border-white/5 text-xs">
                    <td className="px-4 py-2.5">
                      <div className="text-slate-100">{u.full_name || '—'}</div>
                      <div className="text-slate-500 break-all">{u.email}</div>
                      <div className="text-slate-600">{u.schools?.name || ''}</div>
                    </td>
                    <td className="px-4 py-2.5">{u.role}</td>
                    <td className="px-4 py-2.5 text-right space-x-1">
                      <SaButton
                        variant="secondary"
                        disabled={pending}
                        onClick={() =>
                          start(async () => {
                            setErr(null)
                            setMsg(null)
                            const r = await resetUserPasswordAction({
                              userId: u.id,
                              sendEmail: true,
                            })
                            if (r.error) setErr(r.error)
                            else setMsg(`Password regenerada i enviada a ${u.email}`)
                          })
                        }
                      >
                        Reset + email
                      </SaButton>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </SaTable>
        </SaPanel>
      </div>

      <div className="grid lg:grid-cols-3 gap-4">
        <SaPanel>
          <SaPanelHeader title="Emails sospitosos (24h)" subtitle="No coneguts vs usuaris reals" />
          <ul className="p-4 space-y-2 text-xs max-h-80 overflow-y-auto">
            {suspiciousEmails.map((s) => (
              <li key={s.email} className="flex justify-between gap-2 border-b border-white/5 pb-2">
                <span className="break-all text-slate-300">
                  {s.email}{' '}
                  {s.knownUser ? (
                    <SaBadge tone="ok">conegut</SaBadge>
                  ) : (
                    <SaBadge tone="danger">desconegut</SaBadge>
                  )}
                </span>
                <span className="tabular-nums text-white">{s.count}</span>
              </li>
            ))}
          </ul>
        </SaPanel>

        <SaPanel>
          <SaPanelHeader title="Fallades famílies/usuaris" subtitle="Emails existents a profiles" />
          <ul className="p-4 space-y-2 text-xs max-h-80 overflow-y-auto">
            {familyFails.length === 0 ? (
              <li className="text-slate-500">Sense fallades de comptes coneguts.</li>
            ) : (
              familyFails.map((s) => (
                <li key={s.email} className="flex justify-between gap-2 border-b border-white/5 pb-2">
                  <span className="break-all text-slate-300">{s.email}</span>
                  <span className="tabular-nums text-amber-300">{s.count}</span>
                </li>
              ))
            )}
          </ul>
        </SaPanel>

        <SaPanel>
          <SaPanelHeader title="IPs recurrents" subtitle="Des de login_security" />
          <ul className="p-4 space-y-2 text-xs max-h-80 overflow-y-auto">
            {topIps.length === 0 ? (
              <li className="text-slate-500">Sense IPs registrades encara.</li>
            ) : (
              topIps.map((s) => (
                <li key={s.ip} className="flex justify-between gap-2 border-b border-white/5 pb-2">
                  <span className="font-mono text-slate-300">{s.ip}</span>
                  <span className="tabular-nums text-white">{s.count}</span>
                </li>
              ))
            )}
          </ul>
        </SaPanel>
      </div>
    </div>
  )
}
