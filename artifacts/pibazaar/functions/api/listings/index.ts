import { queryShowcase, SHOWCASE_SELLER_ID } from "../../_lib/catalog";
import {
  json,
  mapListing,
  seedShowcase,
  supabaseConfigured,
  supabaseFetch,
  userIdFromRequest,
  type PagesEnv,
} from "../../_lib/db";

interface Context {
  request: Request;
  env: PagesEnv;
}

async function pioneerCount(env: PagesEnv): Promise<number> {
  const res = await supabaseFetch(
    env,
    `listings?select=id&status=eq.active&deleted_at=is.null&seller_id=neq.${SHOWCASE_SELLER_ID}`,
    { headers: { Prefer: "count=exact" } },
  );
  if (!res.ok) throw new Error("listings query failed");
  const range = res.headers.get("content-range");
  const total = range?.split("/")[1];
  if (total && total !== "*") return Number(total);
  const rows = (await res.json()) as unknown[];
  return Array.isArray(rows) ? rows.length : 0;
}

export async function onRequestGet(context: Context): Promise<Response> {
  const url = new URL(context.request.url);
  try {
    if (!supabaseConfigured(context.env)) {
      return json(queryShowcase(url));
    }

    let count = 0;
    try {
      count = await pioneerCount(context.env);
    } catch {
      return json(queryShowcase(url));
    }

    if (count === 0) await seedShowcase(context.env);

    const limit = Math.min(Number(url.searchParams.get("limit") || 30) || 30, 100);
    const offset = Math.max(Number(url.searchParams.get("offset") || 0) || 0, 0);
    const params = new URLSearchParams();
    params.set("select", "*");
    params.set("status", "eq.active");
    params.set("deleted_at", "is.null");
    params.set("seller_id", count === 0 ? `eq.${SHOWCASE_SELLER_ID}` : `neq.${SHOWCASE_SELLER_ID}`);
    params.set("order", url.searchParams.get("sort") === "price_asc"
      ? "price_in_pi.asc"
      : url.searchParams.get("sort") === "price_desc"
        ? "price_in_pi.desc"
        : "created_at.desc");
    params.set("limit", String(limit));
    params.set("offset", String(offset));

    const q = url.searchParams.get("q");
    if (q) params.set("or", `(title.ilike.*${q}*,description.ilike.*${q}*)`);
    const category = url.searchParams.get("category");
    if (category) params.set("category", `eq.${category}`);

    const res = await supabaseFetch(context.env, `listings?${params.toString()}`, {
      headers: { Prefer: "count=exact" },
    });
    if (!res.ok) return json(queryShowcase(url));
    const rows = (await res.json()) as Record<string, unknown>[];
    if (count === 0 && (!Array.isArray(rows) || rows.length === 0)) {
      return json(queryShowcase(url));
    }
    const range = res.headers.get("content-range");
    const totalRaw = range?.split("/")[1];
    const total = totalRaw && totalRaw !== "*" ? Number(totalRaw) : rows.length;
    return json({
      listings: rows.map(mapListing),
      total,
      limit,
      offset,
      showcase: count === 0,
    });
  } catch {
    return json(queryShowcase(url));
  }
}

export async function onRequestPost(context: Context): Promise<Response> {
  try {
    const userId = await userIdFromRequest(context.request, context.env);
    if (!userId) return json({ error: "Unauthorized" }, 401);
    if (!supabaseConfigured(context.env)) {
      return json({ error: "Listings database is not configured" }, 503);
    }
    const body = (await context.request.json()) as Record<string, unknown>;
    const title = typeof body.title === "string" ? body.title.trim() : "";
    const category = typeof body.category === "string" ? body.category.trim() : "";
    const price = Number(body.priceInPi);
    if (!title || !category || !Number.isFinite(price) || price < 0) {
      return json({ error: "Invalid listing" }, 400);
    }
    const res = await supabaseFetch(context.env, "listings", {
      method: "POST",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify({
        seller_id: userId,
        title,
        description: typeof body.description === "string" ? body.description : "",
        price_in_pi: price,
        category,
        condition: typeof body.condition === "string" ? body.condition : "good",
        product_type: typeof body.productType === "string" ? body.productType : "physical",
        status: body.status === "draft" ? "draft" : "active",
        images: Array.isArray(body.images) ? body.images : [],
        city: typeof body.city === "string" ? body.city : null,
        country: typeof body.country === "string" ? body.country : null,
        origin_country: typeof body.originCountry === "string" ? body.originCountry : null,
        allow_offers: body.allowOffers !== false,
      }),
    });
    if (!res.ok) {
      const detail = await res.text();
      return json({ error: "Could not save listing", detail }, 502);
    }
    const rows = (await res.json()) as Record<string, unknown>[];
    const row = rows[0];
    if (!row) return json({ error: "Could not save listing" }, 502);
    return json({ listing: mapListing(row) }, 201);
  } catch {
    return json({ error: "Could not save listing" }, 500);
  }
}
