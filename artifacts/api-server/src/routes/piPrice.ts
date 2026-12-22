import { Router, type IRouter } from "express";
import { asyncHandler } from "../lib/http";

const router: IRouter = Router();

/** Public Pi/USD quote. Never throws — a missing quote is `{ price: null }`. */
router.get(
  "/pi-price",
  asyncHandler(async (_req, res) => {
    try {
      const response = await fetch("https://api.minepi.com/v2/prices/pi");
      if (response.ok) {
        const data = (await response.json()) as { price?: unknown };
        if (typeof data.price === "number") {
          res.json({ price: data.price });
          return;
        }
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
        res.json({ price: typeof price === "number" ? price : null });
        return;
      }
    } catch {
      /* Quote unavailable. */
    }
    res.json({ price: null });
  }),
);

export default router;
