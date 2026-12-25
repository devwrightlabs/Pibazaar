import { env } from "./env";

const PI_API_BASE = "https://api.minepi.com/v2";

/**
 * Pi Platform API identity endpoint (Pi Developer Portal / sandbox.minepi.com).
 * Override with PI_ME_URL (full URL) or PI_API_BASE_URL (origin) for tests.
 */
export const PI_PLATFORM_ME_URL = "https://api.minepi.com/v2/me";
const PI_ME_TIMEOUT_MS = 9000;

export function resolvePiMeUrl(): string {
  const direct = (process.env.PI_ME_URL ?? "").trim();
  if (direct) return direct;
  const base = (process.env.PI_API_BASE_URL ?? "").trim().replace(/\/+$/, "");
  if (base) return base.endsWith("/v2/me") ? base : `${base}/v2/me`;
  return PI_PLATFORM_ME_URL;
}

export interface PiMeResponse {
  uid: string;
  username: string;
}

export class PiApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = "PiApiError";
    this.status = status;
  }
}

/**
 * Verify a Pi SDK access token server-side with the Pi Platform API
 * (GET https://api.minepi.com/v2/me, Authorization: Bearer <accessToken>).
 * Returns ONLY the uid/username Pi returns; any browser-supplied
 * uid/username must be ignored by callers.
 */
export async function verifyPiToken(accessToken: string): Promise<PiMeResponse> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PI_ME_TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(resolvePiMeUrl(), {
      method: "GET",
      headers: {
        Authorization: `Bearer ${accessToken.trim()}`,
        Accept: "application/json",
      },
      signal: controller.signal,
    });
  } catch {
    throw new PiApiError("Failed to verify Pi access token", 503);
  } finally {
    clearTimeout(timer);
  }
  if (res.status === 401 || res.status === 403) {
    throw new PiApiError("Failed to verify Pi access token", 401);
  }
  if (res.status !== 200) {
    throw new PiApiError(
      "Failed to verify Pi access token",
      res.status >= 500 ? 502 : 401,
    );
  }
  const data = (await res.json().catch(() => null)) as {
    uid?: unknown;
    username?: unknown;
  } | null;
  const uid = typeof data?.uid === "string" ? data.uid.trim() : "";
  const username =
    typeof data?.username === "string" ? data.username.trim() : "";
  if (!uid || !username) {
    throw new PiApiError("Invalid Pi response: missing user identity", 502);
  }
  return { uid, username };
}

function requirePiApiKey(): string {
  const key = env.PI_API_KEY;
  if (!key) {
    throw new PiApiError(
      "Pi payments are not configured (missing PI_API_KEY)",
      503,
    );
  }
  return key;
}

/** Approve a pending Pi payment (server-to-server). */
export async function approvePiPayment(paymentId: string): Promise<void> {
  const res = await fetch(`${PI_API_BASE}/payments/${paymentId}/approve`, {
    method: "POST",
    headers: { Authorization: `Key ${requirePiApiKey()}` },
  });
  if (!res.ok) {
    throw new PiApiError(`Failed to approve Pi payment (${res.status})`, 502);
  }
}

/** Complete a Pi payment with its on-chain txid (server-to-server). */
export async function completePiPayment(
  paymentId: string,
  txid: string,
): Promise<void> {
  const res = await fetch(`${PI_API_BASE}/payments/${paymentId}/complete`, {
    method: "POST",
    headers: {
      Authorization: `Key ${requirePiApiKey()}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ txid }),
  });
  if (!res.ok) {
    throw new PiApiError(`Failed to complete Pi payment (${res.status})`, 502);
  }
}

/** Fetch payment details from Pi (used to validate amount/metadata). */
export async function getPiPayment(
  paymentId: string,
): Promise<Record<string, unknown>> {
  const res = await fetch(`${PI_API_BASE}/payments/${paymentId}`, {
    headers: { Authorization: `Key ${requirePiApiKey()}` },
  });
  if (!res.ok) {
    throw new PiApiError(`Failed to fetch Pi payment (${res.status})`, 502);
  }
  return (await res.json()) as Record<string, unknown>;
}
