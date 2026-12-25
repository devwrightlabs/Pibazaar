import { env } from "./env";

const PI_API_BASE = "https://api.minepi.com/v2";

/** Pi App Studio server-side login exchange (Pi Auth ONLY; no Pi API key needed). */
export const APP_STUDIO_LOGIN_URL =
  "https://backend.appstudio-u7cm9zhmha0ruwv8.piappengine.com/pi/auth/v1/login";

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
 * Verify a Pi SDK access token by exchanging it server-side via Pi App Studio
 * (POST /pi/auth/v1/login with { accessToken }). No Pi API key is needed.
 * Returns ONLY the uid/username verified by App Studio; any browser-supplied
 * uid/username must be ignored by callers.
 */
export async function verifyPiToken(accessToken: string): Promise<PiMeResponse> {
  const res = await fetch(APP_STUDIO_LOGIN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ accessToken: accessToken.trim() }),
  });
  if (!res.ok) {
    throw new PiApiError(
      "Failed to verify Pi access token",
      res.status === 401 || res.status === 403 ? 401 : 502,
    );
  }
  const data = (await res.json().catch(() => null)) as {
    sessionToken?: string;
    user?: { uid?: unknown; username?: unknown };
  } | null;
  const uid = typeof data?.user?.uid === "string" ? data.user.uid.trim() : "";
  const username =
    typeof data?.user?.username === "string" ? data.user.username.trim() : "";
  if (!uid || !username) {
    throw new PiApiError("Invalid App Studio response: missing user identity", 502);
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
