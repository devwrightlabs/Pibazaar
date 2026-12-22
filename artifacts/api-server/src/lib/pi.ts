import { env } from "./env";

const PI_API_BASE = "https://api.minepi.com/v2";

/**
 * PiNet-compliant auth exchange. The platform forbids server-side
 * GET https://api.minepi.com/v2/me. Identity comes only from this login
 * endpoint, and only sessionToken, uid, and username are trusted.
 */
const PI_AUTH_LOGIN_URL =
  "https://backend.appstudio-u7cm9zhmha0ruwv8.piappengine.com/pi/auth/v1/login";

export interface PiMeResponse {
  uid: string;
  username: string;
  sessionToken: string;
}

export class PiApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = "PiApiError";
    this.status = status;
  }
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object"
    ? (value as Record<string, unknown>)
    : null;
}

function pickString(source: Record<string, unknown> | null, key: string): string {
  const value = source?.[key];
  return typeof value === "string" ? value.trim() : "";
}

/**
 * Exchange a Pi access token for the Pioneer identity.
 * No Pi API key is used. Only `sessionToken`, `uid`, and `username` from the
 * response are read; every other field is ignored.
 */
export async function verifyPiToken(accessToken: string): Promise<PiMeResponse> {
  const res = await fetch(PI_AUTH_LOGIN_URL, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ accessToken }),
  });
  if (!res.ok) {
    throw new PiApiError("Failed to verify Pi access token", 401);
  }

  const raw = asRecord(await res.json());
  const nested = asRecord(raw?.user) ?? asRecord(raw?.data);
  const uid = pickString(raw, "uid") || pickString(nested, "uid");
  const username = pickString(raw, "username") || pickString(nested, "username");
  const sessionToken =
    pickString(raw, "sessionToken") || pickString(nested, "sessionToken");

  if (!uid || !username || !sessionToken) {
    throw new PiApiError("Invalid Pi auth response", 502);
  }
  return { uid, username, sessionToken };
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
