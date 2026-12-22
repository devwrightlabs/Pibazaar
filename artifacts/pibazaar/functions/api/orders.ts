import {
  json,
  supabaseConfigured,
  supabaseFetch,
  userIdFromRequest,
  type PagesEnv,
} from "../_lib/db";

interface Context {
  request: Request;
  env: PagesEnv;
}

export async function onRequestGet(context: Context): Promise<Response> {
  try {
    const userId = await userIdFromRequest(context.request, context.env);
    if (!userId || !supabaseConfigured(context.env)) {
      return json({ orders: [] });
    }
    const res = await supabaseFetch(
      context.env,
      `escrow_transactions?or=(buyer_id.eq.${userId},seller_id.eq.${userId})&select=*&order=created_at.desc`,
    );
    if (!res.ok) return json({ orders: [] });
    const rows = (await res.json()) as Record<string, unknown>[];
    const orders = (Array.isArray(rows) ? rows : []).map((row) => ({
      id: String(row.id ?? ""),
      listingId: String(row.listing_id ?? ""),
      buyerId: String(row.buyer_id ?? ""),
      sellerId: String(row.seller_id ?? ""),
      amountPi: Number(row.amount_pi ?? 0),
      platformFeePi: Number(row.platform_fee_pi ?? 0),
      status: String(row.status ?? "pending"),
      releaseType: String(row.release_type ?? "shipping"),
      piPaymentId: row.pi_payment_id == null ? null : String(row.pi_payment_id),
      piTxid: row.pi_txid == null ? null : String(row.pi_txid),
      shippingMethod: row.shipping_method == null ? null : String(row.shipping_method),
      shippingCarrier: row.shipping_carrier == null ? null : String(row.shipping_carrier),
      shippingAddressId: row.shipping_address_id == null ? null : String(row.shipping_address_id),
      trackingNumber: row.tracking_number == null ? null : String(row.tracking_number),
      deliveryProof: row.delivery_proof == null ? null : String(row.delivery_proof),
      meetupCode: row.meetup_code == null ? null : String(row.meetup_code),
      milestones: row.milestones ?? null,
      disputeReason: row.dispute_reason == null ? null : String(row.dispute_reason),
      notes: row.notes == null ? null : String(row.notes),
      autoReleaseAt: row.auto_release_at == null ? null : String(row.auto_release_at),
      releasedAt: row.released_at == null ? null : String(row.released_at),
      createdAt: String(row.created_at ?? ""),
      updatedAt: String(row.updated_at ?? ""),
    }));
    return json({ orders });
  } catch {
    return json({ orders: [] });
  }
}
