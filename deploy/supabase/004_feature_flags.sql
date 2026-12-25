-- =============================================================================
-- BazaarNet — Migration 004: Fail-Closed Feature Flags (Wave 1A)
-- =============================================================================
-- Source: DevWright CTO FEATURE_FLAGS_SPEC.md §2B (Supabase Postgres) + §6,
--         modular-rollout-plan.md §4.2 (BazaarNet Wave 1 allocation).
-- Strictly additive & idempotent. Safe to run after 001, 002 and 003.
-- NOT applied to live Supabase by this commit — apply only when approved.
--
-- Every flag ships enabled = FALSE (fail-closed).
--   saved_searches        Tier 0  Wave 1A  (utility)
--   seller_response_badge Tier 0  Wave 1A  (utility)
--   featured_listings     Tier 1  Wave 1B  (monetization — PAUSED, seeded OFF)
-- ZERO Tier 2 (Bahamas DARE Act 2024 regulated) flags are seeded.
-- Max 3 inactive flags per app (spec §1.4) — exactly 3 seeded here.
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.feature_flags (
  key TEXT PRIMARY KEY,
  enabled BOOLEAN NOT NULL DEFAULT FALSE,
  stage TEXT NOT NULL DEFAULT 'wave1' CHECK (stage IN ('draft', 'wave1', 'wave2', 'ga')),
  compliance_tier SMALLINT NOT NULL DEFAULT 0 CHECK (compliance_tier IN (0, 1, 2)),
  requires_legal_signoff BOOLEAN NOT NULL DEFAULT FALSE,
  legal_signoff_ref TEXT,
  description TEXT NOT NULL DEFAULT '',
  updated_by TEXT NOT NULL DEFAULT 'system',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_tier2_requires_legal CHECK (compliance_tier <> 2 OR requires_legal_signoff = TRUE)
);

CREATE TABLE IF NOT EXISTS public.feature_flag_audit (
  id BIGSERIAL PRIMARY KEY,
  flag_key TEXT NOT NULL REFERENCES public.feature_flags(key),
  previous_enabled BOOLEAN NOT NULL,
  new_enabled BOOLEAN NOT NULL,
  actor TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_feature_flag_audit_key_created
  ON public.feature_flag_audit (flag_key, created_at DESC);

ALTER TABLE public.feature_flags ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.feature_flag_audit ENABLE ROW LEVEL SECURITY;

-- Public read-only access to non-sensitive flag states (Worker also supports anon fallback)
DROP POLICY IF EXISTS feature_flags_public_read ON public.feature_flags;
CREATE POLICY feature_flags_public_read
  ON public.feature_flags
  FOR SELECT
  TO anon, authenticated
  USING (TRUE);

-- No anon/authenticated writes; all mutations go through Worker with service-role key + admin auth.
-- feature_flag_audit has zero anon/authenticated policies (append-only via service-role key).
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.feature_flags FROM anon, authenticated;
REVOKE ALL ON public.feature_flag_audit FROM anon, authenticated;

-- ─── Wave 1 seed rows (ALL enabled = FALSE) ──────────────────────────────────
-- ON CONFLICT DO NOTHING so re-running never flips an owner-toggled flag.
INSERT INTO public.feature_flags
  (key, enabled, stage, compliance_tier, requires_legal_signoff, description, updated_by)
VALUES
  ('saved_searches', FALSE, 'wave1', 0, FALSE,
   'Tier 0 utility: save mobile filter and category presets as saved searches.', 'system'),
  ('seller_response_badge', FALSE, 'wave1', 0, FALSE,
   'Tier 0 craft: computed median seller reply-speed badge on listings.', 'system'),
  ('featured_listings', FALSE, 'wave1', 1, FALSE,
   'Tier 1 monetization (PAUSED): featured listing slots. Stays OFF until monetization is unpaused.', 'system')
ON CONFLICT (key) DO NOTHING;
