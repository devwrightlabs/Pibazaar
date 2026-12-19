-- Pi Bazaar — Idempotent Supabase Schema Reconciliation Migration
-- Target project: gxenijxxfzkwlenygfiq (DO NOT RUN without explicit owner approval)
--
-- Goals:
--   1. Reconcile the existing legacy Supabase public schema with the current
--      Pi Bazaar Drizzle schema (lib/db/src/schema/*) and Cloudflare Pages worker.
--   2. Preserve all existing data, especially public.user_profiles and
--      public.user_preferences (untouched; never dropped or truncated).
--   3. Use exact NUMERIC/DECIMAL money columns (never FLOAT/DOUBLE for Pi amounts).
--   4. Be safely re-runnable (idempotent CREATE TYPE / CREATE TABLE IF NOT EXISTS /
--      ALTER TABLE ... ADD COLUMN IF NOT EXISTS / CREATE INDEX IF NOT EXISTS).

BEGIN;

-- ─── 1. Enums (idempotent) ────────────────────────────────────────────────────

DO $$ BEGIN
  CREATE TYPE public.user_role AS ENUM ('user', 'admin');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.theme_preference AS ENUM ('dark', 'light');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.jurisdiction_mode AS ENUM ('local', 'global');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.listing_condition AS ENUM ('new', 'like_new', 'good', 'fair');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.product_type AS ENUM ('physical', 'digital', 'service');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.listing_status AS ENUM ('draft', 'active', 'sold', 'removed', 'scheduled');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.escrow_status AS ENUM (
    'pending', 'funded', 'shipped', 'delivered',
    'released', 'completed', 'auto_released', 'disputed', 'cancelled'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.escrow_release_type AS ENUM ('shipping', 'local_meetup', 'digital');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.shipping_service_range AS ENUM ('local', 'regional', 'international');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Extend legacy pi_listing_status / item_condition enums safely if present so
-- existing columns on public.listings accept current app values without rewriting rows.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_type WHERE typname = 'pi_listing_status') THEN
    ALTER TYPE public.pi_listing_status ADD VALUE IF NOT EXISTS 'draft';
    ALTER TYPE public.pi_listing_status ADD VALUE IF NOT EXISTS 'removed';
    ALTER TYPE public.pi_listing_status ADD VALUE IF NOT EXISTS 'scheduled';
  END IF;
END $$;

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_type WHERE typname = 'item_condition') THEN
    ALTER TYPE public.item_condition ADD VALUE IF NOT EXISTS 'good';
    ALTER TYPE public.item_condition ADD VALUE IF NOT EXISTS 'fair';
  END IF;
END $$;

-- ─── 2. public.users (Pi Auth ONLY identity table) ────────────────────────────

CREATE TABLE IF NOT EXISTS public.users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pi_uid text UNIQUE,
  username text NOT NULL UNIQUE,
  avatar_url text,
  bio text,
  wallet_address text,
  pi_wallet_address text,
  is_verified boolean NOT NULL DEFAULT false,
  is_kyc_verified boolean NOT NULL DEFAULT false,
  role public.user_role NOT NULL DEFAULT 'user',
  is_suspended boolean NOT NULL DEFAULT false,
  trust_score numeric(3, 2) NOT NULL DEFAULT 0,
  total_sales integer NOT NULL DEFAULT 0,
  theme_preference public.theme_preference NOT NULL DEFAULT 'dark',
  jurisdiction_mode public.jurisdiction_mode NOT NULL DEFAULT 'local',
  country text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS pi_uid text,
  ADD COLUMN IF NOT EXISTS username text,
  ADD COLUMN IF NOT EXISTS avatar_url text,
  ADD COLUMN IF NOT EXISTS bio text,
  ADD COLUMN IF NOT EXISTS wallet_address text,
  ADD COLUMN IF NOT EXISTS pi_wallet_address text,
  ADD COLUMN IF NOT EXISTS is_verified boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS is_kyc_verified boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS role public.user_role NOT NULL DEFAULT 'user',
  ADD COLUMN IF NOT EXISTS is_suspended boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS trust_score numeric(3, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS total_sales integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS theme_preference public.theme_preference NOT NULL DEFAULT 'dark',
  ADD COLUMN IF NOT EXISTS jurisdiction_mode public.jurisdiction_mode NOT NULL DEFAULT 'local',
  ADD COLUMN IF NOT EXISTS country text,
  ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

CREATE UNIQUE INDEX IF NOT EXISTS users_pi_uid_uniq ON public.users (pi_uid) WHERE pi_uid IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS users_username_uniq ON public.users (username) WHERE username IS NOT NULL;

-- ─── 3. public.listings ───────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.listings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  seller_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  title text NOT NULL,
  description text NOT NULL DEFAULT '',
  price_in_pi numeric(18, 8) NOT NULL DEFAULT 0,
  category text NOT NULL DEFAULT 'Other',
  condition text NOT NULL DEFAULT 'good',
  product_type public.product_type NOT NULL DEFAULT 'physical',
  status text NOT NULL DEFAULT 'active',
  images text[] NOT NULL DEFAULT ARRAY[]::text[],
  location_lat numeric,
  location_lng numeric,
  city text,
  country text,
  origin_country text,
  allow_offers boolean NOT NULL DEFAULT true,
  is_boosted boolean NOT NULL DEFAULT false,
  is_pro_seller boolean NOT NULL DEFAULT false,
  shipping_carrier text,
  scheduled_for timestamptz,
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.listings
  ADD COLUMN IF NOT EXISTS description text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS price_in_pi numeric(18, 8),
  ADD COLUMN IF NOT EXISTS product_type public.product_type NOT NULL DEFAULT 'physical',
  ADD COLUMN IF NOT EXISTS images text[] NOT NULL DEFAULT ARRAY[]::text[],
  ADD COLUMN IF NOT EXISTS city text,
  ADD COLUMN IF NOT EXISTS country text,
  ADD COLUMN IF NOT EXISTS origin_country text,
  ADD COLUMN IF NOT EXISTS allow_offers boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS is_boosted boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS is_pro_seller boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS shipping_carrier text,
  ADD COLUMN IF NOT EXISTS scheduled_for timestamptz,
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

CREATE INDEX IF NOT EXISTS listings_seller_idx ON public.listings (seller_id);
CREATE INDEX IF NOT EXISTS listings_status_idx ON public.listings (status);
CREATE INDEX IF NOT EXISTS listings_category_idx ON public.listings (category);
CREATE INDEX IF NOT EXISTS listings_created_at_idx ON public.listings (created_at DESC);

-- ─── 4. public.saved_addresses ────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.saved_addresses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  full_name text NOT NULL,
  street_address text NOT NULL,
  city text NOT NULL,
  state_province text,
  postal_code text,
  country_code text NOT NULL,
  phone_number text,
  is_default boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS saved_addresses_user_idx ON public.saved_addresses (user_id);

-- ─── 5. public.escrow_transactions ────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.escrow_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  listing_id uuid REFERENCES public.listings(id) ON DELETE RESTRICT,
  buyer_id uuid REFERENCES public.users(id) ON DELETE RESTRICT,
  seller_id uuid REFERENCES public.users(id) ON DELETE RESTRICT,
  amount_pi numeric(18, 4) NOT NULL DEFAULT 0,
  platform_fee_pi numeric(18, 4) NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'pending',
  release_type public.escrow_release_type NOT NULL DEFAULT 'shipping',
  pi_payment_id text,
  pi_txid text,
  shipping_method text,
  shipping_carrier text,
  shipping_address_id uuid REFERENCES public.saved_addresses(id) ON DELETE SET NULL,
  tracking_number text,
  delivery_proof text,
  meetup_code text,
  milestones jsonb,
  dispute_reason text,
  notes text,
  auto_release_at timestamptz,
  released_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.escrow_transactions
  ADD COLUMN IF NOT EXISTS listing_id uuid REFERENCES public.listings(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS buyer_id uuid REFERENCES public.users(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS seller_id uuid REFERENCES public.users(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS amount_pi numeric(18, 4) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS platform_fee_pi numeric(18, 4) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS release_type public.escrow_release_type NOT NULL DEFAULT 'shipping',
  ADD COLUMN IF NOT EXISTS pi_payment_id text,
  ADD COLUMN IF NOT EXISTS pi_txid text,
  ADD COLUMN IF NOT EXISTS shipping_method text,
  ADD COLUMN IF NOT EXISTS shipping_carrier text,
  ADD COLUMN IF NOT EXISTS shipping_address_id uuid REFERENCES public.saved_addresses(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS tracking_number text,
  ADD COLUMN IF NOT EXISTS delivery_proof text,
  ADD COLUMN IF NOT EXISTS meetup_code text,
  ADD COLUMN IF NOT EXISTS milestones jsonb,
  ADD COLUMN IF NOT EXISTS dispute_reason text,
  ADD COLUMN IF NOT EXISTS notes text,
  ADD COLUMN IF NOT EXISTS auto_release_at timestamptz,
  ADD COLUMN IF NOT EXISTS released_at timestamptz,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

CREATE UNIQUE INDEX IF NOT EXISTS escrow_pi_payment_id_uniq
  ON public.escrow_transactions (pi_payment_id) WHERE pi_payment_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS escrow_buyer_idx ON public.escrow_transactions (buyer_id);
CREATE INDEX IF NOT EXISTS escrow_seller_idx ON public.escrow_transactions (seller_id);
CREATE INDEX IF NOT EXISTS escrow_listing_idx ON public.escrow_transactions (listing_id);
CREATE INDEX IF NOT EXISTS escrow_status_idx ON public.escrow_transactions (status);

-- ─── 6. public.favorites ──────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.favorites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  listing_id uuid NOT NULL REFERENCES public.listings(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Re-point legacy favorites.user_id FK from public.profiles(id) -> public.users(id)
-- when safe (table is currently empty in production).
ALTER TABLE public.favorites DROP CONSTRAINT IF EXISTS favorites_user_id_fkey;
ALTER TABLE public.favorites
  ADD CONSTRAINT favorites_user_id_fkey
  FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;

CREATE UNIQUE INDEX IF NOT EXISTS favorites_user_listing_uniq ON public.favorites (user_id, listing_id);
CREATE INDEX IF NOT EXISTS favorites_user_idx ON public.favorites (user_id);
CREATE INDEX IF NOT EXISTS favorites_listing_idx ON public.favorites (listing_id);

-- ─── 7. public.conversations & public.messages ────────────────────────────────

CREATE TABLE IF NOT EXISTS public.conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  participant_a uuid REFERENCES public.users(id) ON DELETE CASCADE,
  participant_b uuid REFERENCES public.users(id) ON DELETE CASCADE,
  listing_id uuid REFERENCES public.listings(id) ON DELETE SET NULL,
  last_message text,
  last_message_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.conversations
  ADD COLUMN IF NOT EXISTS participant_a uuid REFERENCES public.users(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS participant_b uuid REFERENCES public.users(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS listing_id uuid REFERENCES public.listings(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS last_message text,
  ADD COLUMN IF NOT EXISTS last_message_at timestamptz,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

CREATE UNIQUE INDEX IF NOT EXISTS conversations_pair_listing_unique
  ON public.conversations (participant_a, participant_b, listing_id)
  WHERE participant_a IS NOT NULL AND participant_b IS NOT NULL;
CREATE INDEX IF NOT EXISTS conversations_participant_a_idx ON public.conversations (participant_a);
CREATE INDEX IF NOT EXISTS conversations_participant_b_idx ON public.conversations (participant_b);

CREATE TABLE IF NOT EXISTS public.messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid REFERENCES public.conversations(id) ON DELETE CASCADE,
  sender_id uuid REFERENCES public.users(id) ON DELETE CASCADE,
  content text NOT NULL,
  is_read boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS conversation_id uuid REFERENCES public.conversations(id) ON DELETE CASCADE;

ALTER TABLE public.messages DROP CONSTRAINT IF EXISTS messages_sender_id_fkey;
ALTER TABLE public.messages
  ADD CONSTRAINT messages_sender_id_fkey
  FOREIGN KEY (sender_id) REFERENCES public.users(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS messages_conversation_idx ON public.messages (conversation_id);

-- ─── 8. public.notifications ──────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  type text NOT NULL DEFAULT 'info',
  title text NOT NULL,
  body text,
  is_read boolean NOT NULL DEFAULT false,
  metadata jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.notifications
  ADD COLUMN IF NOT EXISTS type text NOT NULL DEFAULT 'info',
  ADD COLUMN IF NOT EXISTS body text,
  ADD COLUMN IF NOT EXISTS metadata jsonb;

ALTER TABLE public.notifications DROP CONSTRAINT IF EXISTS notifications_user_id_fkey;
ALTER TABLE public.notifications
  ADD CONSTRAINT notifications_user_id_fkey
  FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS notifications_user_idx ON public.notifications (user_id);

-- ─── 9. public.reviews ────────────────────────────────────────────────────────

ALTER TABLE public.reviews
  ADD COLUMN IF NOT EXISTS reviewee_id uuid REFERENCES public.users(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS escrow_id uuid REFERENCES public.escrow_transactions(id) ON DELETE SET NULL;

ALTER TABLE public.reviews DROP CONSTRAINT IF EXISTS reviews_reviewer_id_fkey;
ALTER TABLE public.reviews
  ADD CONSTRAINT reviews_reviewer_id_fkey
  FOREIGN KEY (reviewer_id) REFERENCES public.users(id) ON DELETE CASCADE;

CREATE UNIQUE INDEX IF NOT EXISTS reviews_reviewer_escrow_unique
  ON public.reviews (reviewer_id, escrow_id) WHERE reviewer_id IS NOT NULL AND escrow_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS reviews_reviewee_idx ON public.reviews (reviewee_id);

-- ─── 10. public.platform_revenue ──────────────────────────────────────────────

ALTER TABLE public.platform_revenue
  ADD COLUMN IF NOT EXISTS escrow_id uuid REFERENCES public.escrow_transactions(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS amount_pi numeric(18, 4) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS collected_at timestamptz NOT NULL DEFAULT now();

CREATE INDEX IF NOT EXISTS platform_revenue_escrow_idx ON public.platform_revenue (escrow_id);

-- ─── 11. public.shipping_carriers ─────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.shipping_carriers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  country_code text NOT NULL,
  country_name text,
  service_range public.shipping_service_range NOT NULL DEFAULT 'local',
  website_url text NOT NULL,
  logo_url text,
  description text,
  is_active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS shipping_carriers_country_idx ON public.shipping_carriers (country_code);
CREATE INDEX IF NOT EXISTS shipping_carriers_range_idx ON public.shipping_carriers (service_range);

-- ─── 12. public.pi_payment_events (idempotency ledger for Pi U2A payments) ────

CREATE TABLE IF NOT EXISTS public.pi_payment_events (
  payment_id text PRIMARY KEY,
  txid text,
  kind text NOT NULL,
  status text NOT NULL DEFAULT 'approved',
  amount_pi numeric(18, 4) NOT NULL DEFAULT 0,
  listing_id uuid REFERENCES public.listings(id) ON DELETE SET NULL,
  escrow_id uuid REFERENCES public.escrow_transactions(id) ON DELETE SET NULL,
  user_id uuid REFERENCES public.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS pi_payment_events_user_idx ON public.pi_payment_events (user_id);

-- Note: public.user_profiles and public.user_preferences are intentionally left
-- untouched so existing rows are preserved.

COMMIT;
