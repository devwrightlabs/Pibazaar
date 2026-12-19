-- Pi Bazaar — Marketplace 8 Features Additive Migration
-- Target project: gxenijxxfzkwlenygfiq (DO NOT RUN without explicit owner approval)
-- Depends on: 001_pi_bazaar_schema.sql
--
-- Goals:
--   1. Add schema support for all 8 marketplace features cleanly and idempotently.
--   2. Preserve all existing data and columns (purely additive).
--   3. Use exact NUMERIC(18, 4) for all Pi amounts (never FLOAT/DOUBLE).

BEGIN;

-- ─── Feature 1: Verified Pioneer Badges, Star Ratings & Written Reviews ───────

ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS review_count integer NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS public.reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reviewer_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  reviewee_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  escrow_id uuid REFERENCES public.escrow_transactions(id) ON DELETE SET NULL,
  reviewer_role text NOT NULL DEFAULT 'buyer',
  rating integer NOT NULL DEFAULT 5,
  comment text,
  seller_response text,
  seller_responded_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.reviews
  ADD COLUMN IF NOT EXISTS reviewer_id uuid REFERENCES public.users(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS reviewee_id uuid REFERENCES public.users(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS escrow_id uuid REFERENCES public.escrow_transactions(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS reviewer_role text NOT NULL DEFAULT 'buyer',
  ADD COLUMN IF NOT EXISTS rating integer NOT NULL DEFAULT 5,
  ADD COLUMN IF NOT EXISTS comment text,
  ADD COLUMN IF NOT EXISTS seller_response text,
  ADD COLUMN IF NOT EXISTS seller_responded_at timestamptz,
  ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

DO $$ BEGIN
  ALTER TABLE public.reviews
    ADD CONSTRAINT reviews_rating_range_chk CHECK (rating >= 1 AND rating <= 5);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE public.reviews
    ADD CONSTRAINT reviews_reviewer_role_chk CHECK (reviewer_role IN ('buyer', 'seller'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE UNIQUE INDEX IF NOT EXISTS reviews_reviewer_escrow_unique
  ON public.reviews (reviewer_id, escrow_id) WHERE escrow_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS reviews_reviewee_idx ON public.reviews (reviewee_id, created_at DESC);
CREATE INDEX IF NOT EXISTS reviews_escrow_idx ON public.reviews (escrow_id);

-- ─── Feature 2: Saved-Search Alerts & Price-Drop Watchlist ────────────────────

CREATE TABLE IF NOT EXISTS public.saved_searches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  query text NOT NULL DEFAULT '',
  category text,
  max_price_pi numeric(18, 4),
  notify_enabled boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS saved_searches_user_idx
  ON public.saved_searches (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS saved_searches_notify_category_idx
  ON public.saved_searches (notify_enabled, category) WHERE notify_enabled = true;

CREATE TABLE IF NOT EXISTS public.listing_price_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  listing_id uuid NOT NULL REFERENCES public.listings(id) ON DELETE CASCADE,
  old_price_pi numeric(18, 4) NOT NULL,
  new_price_pi numeric(18, 4) NOT NULL,
  changed_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS listing_price_history_listing_idx
  ON public.listing_price_history (listing_id, changed_at DESC);

-- ─── Feature 3: Recently Viewed & Personalized Discovery ──────────────────────

CREATE TABLE IF NOT EXISTS public.recently_viewed (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  listing_id uuid NOT NULL REFERENCES public.listings(id) ON DELETE CASCADE,
  viewed_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS recently_viewed_user_listing_uniq
  ON public.recently_viewed (user_id, listing_id);
CREATE INDEX IF NOT EXISTS recently_viewed_user_viewed_at_idx
  ON public.recently_viewed (user_id, viewed_at DESC);

-- ─── Feature 4: Photo Proof of Delivery & Buyer Confirmation ──────────────────

ALTER TABLE public.escrow_transactions
  ADD COLUMN IF NOT EXISTS delivery_proof_urls text[] NOT NULL DEFAULT ARRAY[]::text[],
  ADD COLUMN IF NOT EXISTS delivery_proof_note text,
  ADD COLUMN IF NOT EXISTS delivery_proof_submitted_at timestamptz,
  ADD COLUMN IF NOT EXISTS buyer_confirmed_at timestamptz;

-- ─── Feature 5: Buyer–Seller Messaging Tied to Listing / Order ────────────────

ALTER TABLE public.conversations
  ADD COLUMN IF NOT EXISTS escrow_id uuid REFERENCES public.escrow_transactions(id) ON DELETE SET NULL;

DROP INDEX IF EXISTS public.conversations_pair_listing_unique;

CREATE UNIQUE INDEX IF NOT EXISTS conversations_pair_listing_escrow_uniq
  ON public.conversations (
    participant_a,
    participant_b,
    COALESCE(listing_id, '00000000-0000-0000-0000-000000000000'::uuid),
    COALESCE(escrow_id, '00000000-0000-0000-0000-000000000000'::uuid)
  )
  WHERE participant_a IS NOT NULL AND participant_b IS NOT NULL;

CREATE INDEX IF NOT EXISTS conversations_listing_idx ON public.conversations (listing_id);
CREATE INDEX IF NOT EXISTS conversations_escrow_idx ON public.conversations (escrow_id);

-- ─── Feature 7: Seller Analytics (Listing Views) ──────────────────────────────

CREATE TABLE IF NOT EXISTS public.listing_views (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  listing_id uuid NOT NULL REFERENCES public.listings(id) ON DELETE CASCADE,
  viewer_id uuid REFERENCES public.users(id) ON DELETE SET NULL,
  viewed_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS listing_views_listing_idx
  ON public.listing_views (listing_id, viewed_at DESC);
CREATE INDEX IF NOT EXISTS listing_views_viewer_idx
  ON public.listing_views (viewer_id) WHERE viewer_id IS NOT NULL;

-- ─── Feature 8: Structured Dispute Resolution Center ──────────────────────────

DO $$ BEGIN
  CREATE TYPE public.dispute_status AS ENUM (
    'open',
    'evidence_requested',
    'under_review',
    'resolved_buyer',
    'resolved_seller',
    'closed'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS public.disputes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  escrow_id uuid NOT NULL REFERENCES public.escrow_transactions(id) ON DELETE CASCADE,
  opened_by uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  reason_code text NOT NULL,
  description text NOT NULL,
  status public.dispute_status NOT NULL DEFAULT 'open',
  resolution_note text,
  resolved_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
  resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS disputes_escrow_uniq ON public.disputes (escrow_id);
CREATE INDEX IF NOT EXISTS disputes_opened_by_idx ON public.disputes (opened_by);
CREATE INDEX IF NOT EXISTS disputes_status_idx ON public.disputes (status, created_at DESC);

CREATE TABLE IF NOT EXISTS public.dispute_evidence (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  dispute_id uuid NOT NULL REFERENCES public.disputes(id) ON DELETE CASCADE,
  submitted_by uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  evidence_type text NOT NULL DEFAULT 'photo',
  file_url text NOT NULL,
  caption text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS dispute_evidence_dispute_idx
  ON public.dispute_evidence (dispute_id, created_at ASC);

CREATE TABLE IF NOT EXISTS public.dispute_timeline_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  dispute_id uuid NOT NULL REFERENCES public.disputes(id) ON DELETE CASCADE,
  actor_id uuid REFERENCES public.users(id) ON DELETE SET NULL,
  event_type text NOT NULL,
  summary text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS dispute_timeline_events_dispute_idx
  ON public.dispute_timeline_events (dispute_id, created_at ASC);

COMMIT;
