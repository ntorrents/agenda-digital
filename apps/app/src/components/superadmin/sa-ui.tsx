'use client'

import { cn } from '@/lib/utils'

/** Design system Superadmin — slate + teal (Petit Diari), no violet genérico */
export function SaShell({ children }: { children: React.ReactNode }) {
  return <div className="sa-shell min-h-full">{children}</div>
}

export function SaPanel({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        'rounded-2xl border border-white/8 bg-slate-900/70 shadow-[0_1px_0_rgba(255,255,255,0.04)] backdrop-blur-sm overflow-hidden',
        className
      )}
    >
      {children}
    </div>
  )
}

export function SaPanelHeader({
  title,
  subtitle,
  action,
}: {
  title: string
  subtitle?: string
  action?: React.ReactNode
}) {
  return (
    <div className="px-5 py-4 border-b border-white/6 flex items-start justify-between gap-3">
      <div>
        <h3 className="text-sm font-semibold tracking-tight text-slate-100">{title}</h3>
        {subtitle ? <p className="text-[11px] text-slate-500 mt-0.5">{subtitle}</p> : null}
      </div>
      {action}
    </div>
  )
}

export function SaKpi({
  label,
  value,
  hint,
  tone = 'neutral',
}: {
  label: string
  value: React.ReactNode
  hint?: string
  tone?: 'neutral' | 'ok' | 'warn' | 'danger'
}) {
  const tones = {
    neutral: 'from-slate-800/80 to-slate-900/80 border-white/8',
    ok: 'from-teal-950/80 to-slate-900/80 border-teal-500/20',
    warn: 'from-amber-950/50 to-slate-900/80 border-amber-500/20',
    danger: 'from-rose-950/60 to-slate-900/80 border-rose-500/25',
  }
  return (
    <div className={cn('rounded-2xl border bg-gradient-to-br p-4', tones[tone])}>
      <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500">{label}</p>
      <p className="mt-2 text-2xl font-semibold tabular-nums text-white tracking-tight">{value}</p>
      {hint ? <p className="mt-1 text-[11px] text-slate-500">{hint}</p> : null}
    </div>
  )
}

export function SaInput(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      {...props}
      className={cn(
        'w-full bg-slate-950/80 border border-white/10 rounded-xl px-3 py-2 text-sm text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-teal-500/50 focus:ring-2 focus:ring-teal-500/15',
        props.className
      )}
    />
  )
}

export function SaSelect(props: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      {...props}
      className={cn(
        'w-full bg-slate-950/80 border border-white/10 rounded-xl px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-teal-500/50',
        props.className
      )}
    />
  )
}

export function SaTextarea(props: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      {...props}
      className={cn(
        'w-full bg-slate-950/80 border border-white/10 rounded-xl px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-teal-500/50 resize-y min-h-[80px]',
        props.className
      )}
    />
  )
}

export function SaLabel({ children }: { children: React.ReactNode }) {
  return (
    <label className="block text-[10px] font-semibold text-slate-500 uppercase tracking-[0.12em] mb-1.5">
      {children}
    </label>
  )
}

export function SaButton({
  children,
  variant = 'primary',
  className,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'danger' | 'ghost'
}) {
  const variants = {
    primary: 'bg-teal-600 hover:bg-teal-500 text-white shadow-lg shadow-teal-900/30',
    secondary: 'bg-slate-800 hover:bg-slate-700 text-slate-100 border border-white/10',
    danger: 'bg-rose-950/70 hover:bg-rose-900/80 text-rose-200 border border-rose-800/50',
    ghost: 'bg-transparent hover:bg-white/5 text-slate-400',
  }
  return (
    <button
      {...props}
      className={cn(
        'inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors disabled:opacity-50',
        variants[variant],
        className
      )}
    >
      {children}
    </button>
  )
}

export function SaTable({ children }: { children: React.ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">{children}</table>
    </div>
  )
}

export function SaMessage({ type, children }: { type: 'ok' | 'err'; children: React.ReactNode }) {
  return (
    <p
      className={cn(
        'text-xs font-medium px-3 py-2 rounded-xl',
        type === 'ok'
          ? 'bg-teal-950/50 text-teal-200 border border-teal-800/40'
          : 'bg-rose-950/40 text-rose-200 border border-rose-800/40'
      )}
    >
      {children}
    </p>
  )
}

export function SaBadge({
  children,
  tone = 'neutral',
}: {
  children: React.ReactNode
  tone?: 'neutral' | 'ok' | 'warn' | 'danger'
}) {
  const tones = {
    neutral: 'bg-slate-800 text-slate-300 border-white/10',
    ok: 'bg-teal-950 text-teal-300 border-teal-800/50',
    warn: 'bg-amber-950 text-amber-300 border-amber-800/50',
    danger: 'bg-rose-950 text-rose-300 border-rose-800/50',
  }
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold',
        tones[tone]
      )}
    >
      {children}
    </span>
  )
}

export function SaPageHeader({
  eyebrow,
  title,
  description,
  action,
}: {
  eyebrow?: string
  title: string
  description?: string
  action?: React.ReactNode
}) {
  return (
    <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div>
        {eyebrow ? (
          <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-teal-400/80 mb-1">
            {eyebrow}
          </p>
        ) : null}
        <h1 className="text-2xl font-semibold tracking-tight text-white">{title}</h1>
        {description ? <p className="mt-1 text-sm text-slate-500 max-w-2xl">{description}</p> : null}
      </div>
      {action}
    </div>
  )
}

export function SaTabs({
  tabs,
  active,
  onChange,
}: {
  tabs: { id: string; label: string }[]
  active: string
  onChange: (id: string) => void
}) {
  return (
    <div className="flex gap-1 border-b border-white/6 px-2 overflow-x-auto">
      {tabs.map((tab) => (
        <button
          key={tab.id}
          type="button"
          onClick={() => onChange(tab.id)}
          className={cn(
            'px-3 py-2.5 text-xs font-semibold whitespace-nowrap border-b-2 transition-colors',
            active === tab.id
              ? 'border-teal-500 text-white'
              : 'border-transparent text-slate-500 hover:text-slate-300'
          )}
        >
          {tab.label}
        </button>
      ))}
    </div>
  )
}

export function SaField({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <SaLabel>{label}</SaLabel>
      {children}
    </div>
  )
}
