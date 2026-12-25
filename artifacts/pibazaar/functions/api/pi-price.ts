import { json } from "../_lib/db";

export async function onRequestGet(): Promise<Response> {
  try {
    const response = await fetch("https://api.minepi.com/v2/prices/pi");
    if (response.ok) {
      const data = (await response.json()) as { price?: unknown };
      if (typeof data.price === "number") return json({ price: data.price });
    }
  } catch {
    /* Fall through to the public market quote. */
  }
  try {
    const market = await fetch(
      "https://api.coingecko.com/api/v3/simple/price?ids=pi-network&vs_currencies=usd",
    );
    if (market.ok) {
      const data = (await market.json()) as { "pi-network"?: { usd?: unknown } };
      const price = data["pi-network"]?.usd;
      return json({ price: typeof price === "number" ? price : null });
    }
  } catch {
    /* Quote unavailable. */
  }
  return json({ price: null });
}
