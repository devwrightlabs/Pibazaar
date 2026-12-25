-- =============================================================================
-- BazaarNet — Migration 003: Support & Feedback Hub + Non-Custodial Seller Add-Ons
-- =============================================================================
-- Strictly additive & idempotent. Safe to run after 001 and 002.
-- All Pi amounts use exact NUMERIC(18, 4).
-- BazaarNet is strictly non-custodial: seller add-ons are direct one-time Pi
-- payments with fixed transparent pricing and zero custodial wallet balances.
-- =============================================================================

-- ─── 1. Support & Feedback Hub ───────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.support_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('bug', 'feature', 'ticket')),
  visibility TEXT NOT NULL DEFAULT 'public' CHECK (visibility IN ('public', 'private')),
  title TEXT NOT NULL CHECK (char_length(title) BETWEEN 3 AND 160),
  description TEXT NOT NULL CHECK (char_length(description) BETWEEN 5 AND 4000),
  category TEXT NOT NULL DEFAULT 'general' CHECK (char_length(category) <= 60),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'triaged', 'in_progress', 'resolved', 'closed')),
  upvote_count INTEGER NOT NULL DEFAULT 0 CHECK (upvote_count >= 0),
  admin_note TEXT,
  triaged_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_support_items_visibility_kind
  ON public.support_items (visibility, kind, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_support_items_user_id
  ON public.support_items (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.support_upvotes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  item_id UUID NOT NULL REFERENCES public.support_items(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_support_upvotes_item_user UNIQUE (item_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_support_upvotes_user_id
  ON public.support_upvotes (user_id);

CREATE TABLE IF NOT EXISTS public.support_comments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  item_id UUID NOT NULL REFERENCES public.support_items(id) ON DELETE CASCADE,
  author_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
  is_admin BOOLEAN NOT NULL DEFAULT false,
  body TEXT NOT NULL CHECK (char_length(body) BETWEEN 1 AND 2000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_support_comments_item_id
  ON public.support_comments (item_id, created_at ASC);

-- ─── 2. Non-Custodial Seller / Listing Add-On Orders ─────────────────────────

CREATE TABLE IF NOT EXISTS public.seller_addon_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  seller_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  listing_id UUID REFERENCES public.listings(id) ON DELETE SET NULL,
  addon_code TEXT NOT NULL CHECK (addon_code IN ('featured_boost_7d', 'pro_seller_monthly')),
  amount_pi NUMERIC(18, 4) NOT NULL CHECK (amount_pi > 0),
  payment_rail TEXT NOT NULL CHECK (payment_rail IN ('pi_u2a', 'pipeg', 'simulated')),
  payment_id TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'active', 'expired', 'canceled')),
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_seller_addon_orders_seller_id
  ON public.seller_addon_orders (seller_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_seller_addon_orders_listing_id
  ON public.seller_addon_orders (listing_id)
  WHERE listing_id IS NOT NULL;

-- ─── 3. Row-Level Security (Strict Private Isolation) ────────────────────────

ALTER TABLE public.support_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.support_upvotes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.support_comments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.seller_addon_orders ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  CREATE POLICY support_items_public_read
    ON public.support_items
    FOR SELECT
    USING (visibility = 'public');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  CREATE POLICY support_comments_public_read
    ON public.support_comments
    FOR SELECT
    USING (
      EXISTS (
        SELECT 1 FROM public.support_items si
        WHERE si.id = support_comments.item_id
          AND si.visibility = 'public'
      )
    );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- Private support tickets, upvotes, and seller_addon_orders are accessed
-- exclusively through the authenticated Cloudflare Worker using the
-- Supabase service-role key, with strict per-user ownership checks.
