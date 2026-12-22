-- Idempotent community showcase seed.
-- Inserts a labeled sample catalog only when those stable ids are absent.
-- Real Pioneer listings are never overwritten. Safe to re-run.

INSERT INTO "users" (
  "id", "pi_uid", "username", "bio", "is_verified", "trust_score", "total_sales", "country"
)
VALUES (
  '11111111-1111-4111-8111-111111111111',
  'bazaarnet-community-showcase',
  'Community Showcase',
  'Sample listings so BazaarNet is browsable before neighbors list. Not a real seller.',
  true,
  5.00,
  0,
  'Global'
)
ON CONFLICT ("id") DO NOTHING;
--> statement-breakpoint

INSERT INTO "listings" (
  "id", "seller_id", "title", "description", "price_in_pi", "category",
  "condition", "product_type", "status", "images", "city", "country", "origin_country", "allow_offers"
)
VALUES
  (
    '11111111-1111-4111-8111-111111111101',
    '11111111-1111-4111-8111-111111111111',
    'Everyday smartphone, unlocked',
    'Community showcase — not a live offer. A clean photo-first example of a local electronics listing on BazaarNet.',
    42.0000, 'Electronics', 'good', 'physical', 'active',
    ARRAY['https://images.unsplash.com/photo-1511707171634-5f897ff02aa9?auto=format&fit=crop&w=900&q=80']::text[],
    'Nassau', 'Bahamas', 'Bahamas', false
  ),
  (
    '11111111-1111-4111-8111-111111111102',
    '11111111-1111-4111-8111-111111111111',
    'Studio headphones',
    'Community showcase — not a live offer. Sample listing so the marketplace is browsable before neighbors publish.',
    18.5000, 'Electronics', 'like_new', 'physical', 'active',
    ARRAY['https://images.unsplash.com/photo-1505740420928-5e560c06d30e?auto=format&fit=crop&w=900&q=80']::text[],
    'Miami', 'United States', 'United States', false
  ),
  (
    '11111111-1111-4111-8111-111111111103',
    '11111111-1111-4111-8111-111111111111',
    'Weekend sneakers',
    'Community showcase — not a live offer. Fashion card with a square product photo and a Pi price.',
    12.0000, 'Fashion', 'good', 'physical', 'active',
    ARRAY['https://images.unsplash.com/photo-1542291026-7eec264c27ff?auto=format&fit=crop&w=900&q=80']::text[],
    'London', 'United Kingdom', 'United Kingdom', false
  ),
  (
    '11111111-1111-4111-8111-111111111104',
    '11111111-1111-4111-8111-111111111111',
    'Mirrorless camera body',
    'Community showcase — not a live offer. Example of a higher-priced local pickup listing.',
    96.0000, 'Electronics', 'good', 'physical', 'active',
    ARRAY['https://images.unsplash.com/photo-1516035069371-29a1b244cc32?auto=format&fit=crop&w=900&q=80']::text[],
    'Toronto', 'Canada', 'Canada', false
  ),
  (
    '11111111-1111-4111-8111-111111111105',
    '11111111-1111-4111-8111-111111111111',
    'Potted olive tree',
    'Community showcase — not a live offer. Home and garden sample for the neighborhood feed.',
    7.2500, 'Home', 'new', 'physical', 'active',
    ARRAY['https://images.unsplash.com/photo-1485955900006-10f4d324d411?auto=format&fit=crop&w=900&q=80']::text[],
    'Lisbon', 'Portugal', 'Portugal', false
  ),
  (
    '11111111-1111-4111-8111-111111111106',
    '11111111-1111-4111-8111-111111111111',
    'City bicycle',
    'Community showcase — not a live offer. Vehicles sample with a location pill.',
    55.0000, 'Vehicles', 'good', 'physical', 'active',
    ARRAY['https://images.unsplash.com/photo-1485965120184-e220f721d03e?auto=format&fit=crop&w=900&q=80']::text[],
    'Amsterdam', 'Netherlands', 'Netherlands', false
  ),
  (
    '11111111-1111-4111-8111-111111111107',
    '11111111-1111-4111-8111-111111111111',
    'Ceramic pour-over set',
    'Community showcase — not a live offer. A small home listing with a warm product photo.',
    4.5000, 'Home', 'new', 'physical', 'active',
    ARRAY['https://images.unsplash.com/photo-1495474472287-4d71bcdd2085?auto=format&fit=crop&w=900&q=80']::text[],
    'Seoul', 'South Korea', 'South Korea', false
  ),
  (
    '11111111-1111-4111-8111-111111111108',
    '11111111-1111-4111-8111-111111111111',
    'Paperback novel bundle',
    'Community showcase — not a live offer. Books sample so an empty area never looks abandoned.',
    3.0000, 'Books', 'good', 'physical', 'active',
    ARRAY['https://images.unsplash.com/photo-1544947950-fa07a98d237f?auto=format&fit=crop&w=900&q=80']::text[],
    'Accra', 'Ghana', 'Ghana', false
  )
ON CONFLICT ("id") DO NOTHING;
