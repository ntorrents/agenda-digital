-- Rate limit / lockout de login (PRE + PRO).
-- Solo service_role / server actions con admin client.
-- Checklist: ¿Aplicado en PRE? ¿Aplicado en PRO?

CREATE TABLE IF NOT EXISTS public.login_security (
  email_normalized TEXT PRIMARY KEY,
  fail_count INTEGER NOT NULL DEFAULT 0,
  cooldown_until TIMESTAMPTZ,
  locked_at TIMESTAMPTZ,
  locked_reason TEXT,
  last_ip TEXT,
  last_attempt_at TIMESTAMPTZ,
  captcha_required BOOLEAN NOT NULL DEFAULT false,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS login_security_locked_idx
  ON public.login_security (locked_at)
  WHERE locked_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS login_security_cooldown_idx
  ON public.login_security (cooldown_until)
  WHERE cooldown_until IS NOT NULL;

ALTER TABLE public.login_security ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "login_security_service_only" ON public.login_security;
CREATE POLICY "login_security_service_only"
  ON public.login_security
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

COMMENT ON TABLE public.login_security IS
  'Intentos fallidos de login, cooldowns y bloqueos. Escalado: 7→15min, +5→30min, +3(total15)→bloqueo.';
