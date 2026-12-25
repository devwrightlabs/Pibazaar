import { findShowcase, showcaseSeller } from "../../_lib/catalog";
import {
  json,
  mapListing,
  supabaseConfigured,
  supabaseFetch,
  type PagesEnv,
} from "../../_lib/db";

interface Context {
  request: Request;
  env: PagesEnv;
  params: { id: string };
}

export async function onRequestGet(context: Context): Promise<Response> {
  const id = context.params.id;
  try {
    if (supabaseConfigured(context.env)) {
      const res = await supabaseFetch(
        context.env,
        `listings?id=eq.${encodeURIComponent(id)}&deleted_at=is.null&select=*`,
      );
      if (res.ok) {
        const rows = (await res.json()) as Record<string, unknown>[];
        const row = rows[0];
        if (row) {
          const listing = mapListing(row);
          let seller = null;
          const sellerRes = await supabaseFetch(
            context.env,
            `users?id=eq.${encodeURIComponent(listing.sellerId)}&select=id,username,avatar_url,bio,trust_score,total_sales,is_verified,is_kyc_verified,created_at`,
          );
          if (sellerRes.ok) {
            const users = (await sellerRes.json()) as Record<string, unknown>[];
            const user = users[0];
            if (user) {
              seller = {
                id: String(user.id),
                username: String(user.username ?? ""),
                avatarUrl: user.avatar_url == null ? null : String(user.avatar_url),
                bio: user.bio == null ? null : String(user.bio),
                trustScore: Number(user.trust_score ?? 0),
                totalSales: Number(user.total_sales ?? 0),
                isVerified: Boolean(user.is_verified),
                isKycVerified: Boolean(user.is_kyc_verified),
                createdAt: String(user.created_at ?? ""),
              };
            }
          }
          return json({ listing, seller, showcase: listing.showcase });
        }
      }
    }
  } catch {
    /* Fall through to the in-memory showcase. */
  }

  const showcase = findShowcase(id);
  if (showcase) {
    return json({ listing: showcase, seller: showcaseSeller(), showcase: true });
  }
  return json({ error: "Listing not found" }, 404);
}
