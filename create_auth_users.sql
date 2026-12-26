CREATE TABLE IF NOT EXISTS public.app_users (
  email text PRIMARY KEY CHECK (email = lower(email)),
  name text NOT NULL DEFAULT '',
  empcode text NOT NULL DEFAULT '',
  working_status text NOT NULL DEFAULT '',
  sync_run_id uuid,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.app_users ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can read their own allowlist record" ON public.app_users;
CREATE POLICY "Users can read their own allowlist record"
  ON public.app_users
  FOR SELECT
  TO authenticated
  USING (lower(email) = lower(auth.jwt() ->> 'email'));

REVOKE ALL ON public.app_users FROM anon;
GRANT SELECT ON public.app_users TO authenticated;

CREATE INDEX IF NOT EXISTS idx_app_users_working_status
  ON public.app_users (working_status);

CREATE OR REPLACE FUNCTION public.is_app_user_allowed(candidate_email text)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.app_users
    WHERE email = lower(trim(candidate_email))
      AND working_status = 'permanent'
  );
$$;

REVOKE ALL ON FUNCTION public.is_app_user_allowed(text) FROM public;
GRANT EXECUTE ON FUNCTION public.is_app_user_allowed(text) TO anon, authenticated;
