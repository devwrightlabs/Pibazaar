import {
  SHOWCASE_ITEMS,
  SHOWCASE_SELLER_ID,
} from "./catalog";

export interface PagesEnv {
  SUPABASE_URL?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  SUPABASE_ANON_KEY?: string;
  JWT_SECRET?: string;
}

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}

function supabaseKey(env: PagesEnv): string | null {
  return env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_ANON_KEY || null;
}

export function supabaseConfigured(env: PagesEnv): boolean {
  return Boolean(env.SUPABASE_URL && supabaseKey(env));
}

export async function supabaseFetch(
  env: PagesEnv,
  path: string,
  init: RequestInit = {},
): Promise<Response> {
  const key = supabaseKey(env);
  if (!env.SUPABASE_URL || !key) {
    throw new Error("Supabase is not configured");
  }
  const headers = new Headers(init.headers);
  headers.set("apikey", key);
  headers.set("Authorization", `Bearer ${key}`);
  if (init.body && !headers.has("content-type")) {
    headers.set("content-type", "application/json");
  }
  return fetch(`${env.SUPABASE_URL.replace(/\/$/, "")}/rest/v1/${path}`, {
    ...init,
    headers,
  });
}

function b64urlToBytes(value: string): Uint8Array {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((value.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** Verify the HS256 JWT issued by the BazaarNet API. Returns the user id or null. */
export async function userIdFromRequest(
  request: Request,
  env: PagesEnv,
): Promise<string | null> {
  const header = request.headers.get("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!token || !env.JWT_SECRET) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const data = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(env.JWT_SECRET),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"],
  );
  const ok = await crypto.subtle.verify("HMAC", key, b64urlToBytes(parts[2]), data);
  if (!ok) return null;
  try {
    const payload = JSON.parse(new TextDecoder().decode(b64urlToBytes(parts[1]))) as {
      sub?: unknown;
      exp?: unknown;
    };
    if (typeof payload.exp === "number" && payload.exp * 1000 < Date.now()) return null;
    return typeof payload.sub === "string" ? payload.sub : null;
  } catch {
    return null;
  }
}

export function mapListing(row: Record<string, unknown>) {
  const images = Array.isArray(row.images) ? row.images.map(String) : [];
  return {
    id: String(row.id ?? ""),
    sellerId: String(row.seller_id ?? ""),
    title: String(row.title ?? ""),
    description: String(row.description ?? ""),
    priceInPi: Number(row.price_in_pi ?? 0),
    category: String(row.category ?? ""),
    condition: String(row.condition ?? "good"),
    productType: String(row.product_type ?? "physical"),
    status: String(row.status ?? "active"),
    images,
    locationLat: row.location_lat == null ? null : Number(row.location_lat),
    locationLng: row.location_lng == null ? null : Number(row.location_lng),
    city: row.city == null ? null : String(row.city),
    country: row.country == null ? null : String(row.country),
    originCountry: row.origin_country == null ? null : String(row.origin_country),
    allowOffers: Boolean(row.allow_offers ?? true),
    isBoosted: Boolean(row.is_boosted),
    isProSeller: Boolean(row.is_pro_seller),
    shippingCarrier: row.shipping_carrier == null ? null : String(row.shipping_carrier),
    scheduledFor: row.scheduled_for == null ? null : String(row.scheduled_for),
    deletedAt: row.deleted_at == null ? null : String(row.deleted_at),
    createdAt: String(row.created_at ?? ""),
    updatedAt: String(row.updated_at ?? ""),
    showcase: String(row.seller_id ?? "") === SHOWCASE_SELLER_ID,
  };
}

/** Idempotent upsert of the showcase seller and sample listings. Never throws. */
export async function seedShowcase(env: PagesEnv): Promise<void> {
  if (!supabaseConfigured(env)) return;
  try {
    await supabaseFetch(env, "users?on_conflict=id", {
      method: "POST",
      headers: { Prefer: "resolution=ignore-duplicates,return=minimal" },
      body: JSON.stringify({
        id: SHOWCASE_SELLER_ID,
        pi_uid: "bazaarnet-community-showcase",
        username: "Community Showcase",
        bio: "Sample listings so BazaarNet is browsable before neighbors list. Not a real seller.",
        is_verified: true,
        trust_score: 5,
        total_sales: 0,
        country: "Global",
      }),
    });
    await supabaseFetch(env, "listings?on_conflict=id", {
      method: "POST",
      headers: { Prefer: "resolution=ignore-duplicates,return=minimal" },
      body: JSON.stringify(
        SHOWCASE_ITEMS.map((item) => ({
          id: item.id,
          seller_id: SHOWCASE_SELLER_ID,
          title: item.title,
          description: item.description,
          price_in_pi: item.priceInPi,
          category: item.category,
          condition: item.condition,
          product_type: item.productType,
          status: "active",
          images: item.images,
          city: item.city,
          country: item.country,
          origin_country: item.country,
          allow_offers: false,
        })),
      ),
    });
  } catch {
    /* Showcase can still be served from memory. */
  }
}
