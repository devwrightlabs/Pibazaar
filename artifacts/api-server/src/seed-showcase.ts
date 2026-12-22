/**
 * Idempotent starter catalog.
 * Inserts the community showcase seller and sample listings only when those
 * ids are absent. Safe to run more than once against Supabase Postgres or the
 * local pglite database.
 *
 *   JWT_SECRET=dev pnpm --filter @workspace/api-server seed
 */
import { initDb } from "@workspace/db";
import { ensureShowcaseSeed } from "./lib/showcase";

await initDb();
await ensureShowcaseSeed();
console.log("BazaarNet community showcase catalog is ready.");
