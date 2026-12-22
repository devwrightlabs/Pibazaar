import { Router, type IRouter } from "express";
import { desc, eq, or } from "drizzle-orm";
import { db, escrowTransactions } from "@workspace/db";
import { asyncHandler } from "../lib/http";
import { optionalAuth } from "../middlewares/auth";
import { serializeEscrow } from "../lib/serialize";
import { isMissingRelation } from "../lib/showcase";

const router: IRouter = Router();

/**
 * Order history. An empty account (or a database that has no order rows yet)
 * returns `{ orders: [] }` instead of erroring. Unauthenticated callers also
 * receive an empty list so the phone UI can render its empty state.
 */
router.get(
  "/orders",
  optionalAuth,
  asyncHandler(async (req, res) => {
    if (!req.user) {
      res.json({ orders: [] });
      return;
    }

    try {
      const rows = await db
        .select()
        .from(escrowTransactions)
        .where(
          or(
            eq(escrowTransactions.buyerId, req.user.id),
            eq(escrowTransactions.sellerId, req.user.id),
          ),
        )
        .orderBy(desc(escrowTransactions.createdAt));

      res.json({ orders: rows.map(serializeEscrow) });
    } catch (err) {
      if (isMissingRelation(err)) {
        res.json({ orders: [] });
        return;
      }
      throw err;
    }
  }),
);

export default router;
