import { and, eq, isNull, ne, sql } from "drizzle-orm";
import { db, listings, users } from "@workspace/db";

/** Stable seller row for community showcase listings. Not a real Pioneer. */
export const SHOWCASE_SELLER_ID = "11111111-1111-4111-8111-111111111111";
export const SHOWCASE_PI_UID = "bazaarnet-community-showcase";
export const SHOWCASE_USERNAME = "Community Showcase";

export interface ShowcaseItem {
  id: string;
  title: string;
  description: string;
  priceInPi: number;
  category: string;
  condition: "new" | "like_new" | "good" | "fair";
  productType: "physical" | "digital" | "service";
  images: string[];
  city: string;
  country: string;
}

const photo = (id: string) =>
  `https://images.unsplash.com/${id}?auto=format&fit=crop&w=900&q=80`;

/**
 * Starter catalog. Shown only while the live marketplace has zero listings
 * created by real Pioneers. Copy on every row says it is a community showcase.
 */
export const SHOWCASE_ITEMS: ShowcaseItem[] = [
  {
    id: "11111111-1111-4111-8111-111111111101",
    title: "Everyday smartphone, unlocked",
    description:
      "Community showcase — not a live offer. A clean photo-first example of a local electronics listing on BazaarNet.",
    priceInPi: 42,
    category: "Electronics",
    condition: "good",
    productType: "physical",
    images: [photo("photo-1511707171634-5f897ff02aa9")],
    city: "Nassau",
    country: "Bahamas",
  },
  {
    id: "11111111-1111-4111-8111-111111111102",
    title: "Studio headphones",
    description:
      "Community showcase — not a live offer. Sample listing so the marketplace is browsable before neighbors publish.",
    priceInPi: 18.5,
    category: "Electronics",
    condition: "like_new",
    productType: "physical",
    images: [photo("photo-1505740420928-5e560c06d30e")],
    city: "Miami",
    country: "United States",
  },
  {
    id: "11111111-1111-4111-8111-111111111103",
    title: "Weekend sneakers",
    description:
      "Community showcase — not a live offer. Fashion card with a square product photo and a Pi price.",
    priceInPi: 12,
    category: "Fashion",
    condition: "good",
    productType: "physical",
    images: [photo("photo-1542291026-7eec264c27ff")],
    city: "London",
    country: "United Kingdom",
  },
  {
    id: "11111111-1111-4111-8111-111111111104",
    title: "Mirrorless camera body",
    description:
      "Community showcase — not a live offer. Example of a higher-priced local pickup listing.",
    priceInPi: 96,
    category: "Electronics",
    condition: "good",
    productType: "physical",
    images: [photo("photo-1516035069371-29a1b244cc32")],
    city: "Toronto",
    country: "Canada",
  },
  {
    id: "11111111-1111-4111-8111-111111111105",
    title: "Potted olive tree",
    description:
      "Community showcase — not a live offer. Home and garden sample for the neighborhood feed.",
    priceInPi: 7.25,
    category: "Home",
    condition: "new",
    productType: "physical",
    images: [photo("photo-1485955900006-10f4d324d411")],
    city: "Lisbon",
    country: "Portugal",
  },
  {
    id: "11111111-1111-4111-8111-111111111106",
    title: "City bicycle",
    description:
      "Community showcase — not a live offer. Vehicles sample with a location pill.",
    priceInPi: 55,
    category: "Vehicles",
    condition: "good",
    productType: "physical",
    images: [photo("photo-1485965120184-e220f721d03e")],
    city: "Amsterdam",
    country: "Netherlands",
  },
  {
    id: "11111111-1111-4111-8111-111111111107",
    title: "Ceramic pour-over set",
    description:
      "Community showcase — not a live offer. A small home listing with a warm product photo.",
    priceInPi: 4.5,
    category: "Home",
    condition: "new",
    productType: "physical",
    images: [photo("photo-1495474472287-4d71bcdd2085")],
    city: "Seoul",
    country: "South Korea",
  },
  {
    id: "11111111-1111-4111-8111-111111111108",
    title: "Paperback novel bundle",
    description:
      "Community showcase — not a live offer. Books sample so an empty area never looks abandoned.",
    priceInPi: 3,
    category: "Books",
    condition: "good",
    productType: "physical",
    images: [photo("photo-1544947950-fa07a98d237f")],
    city: "Accra",
    country: "Ghana",
  },
];

const SHOWCASE_CREATED_AT = "2026-06-01T12:00:00.000Z";

export function showcaseSeller() {
  return {
    id: SHOWCASE_SELLER_ID,
    username: SHOWCASE_USERNAME,
    avatarUrl: null,
    bio: "Sample listings so BazaarNet is browsable before neighbors list. Not a real seller.",
    trustScore: 5,
    totalSales: 0,
    isVerified: true,
    isKycVerified: false,
    createdAt: SHOWCASE_CREATED_AT,
  };
}

export function toShowcaseListing(item: ShowcaseItem) {
  return {
    id: item.id,
    sellerId: SHOWCASE_SELLER_ID,
    title: item.title,
    description: item.description,
    priceInPi: item.priceInPi,
    category: item.category,
    condition: item.condition,
    productType: item.productType,
    status: "active" as const,
    images: item.images,
    locationLat: null,
    locationLng: null,
    city: item.city,
    country: item.country,
    originCountry: item.country,
    allowOffers: false,
    isBoosted: false,
    isProSeller: false,
    shippingCarrier: null,
    scheduledFor: null,
    deletedAt: null,
    createdAt: SHOWCASE_CREATED_AT,
    updatedAt: SHOWCASE_CREATED_AT,
    showcase: true as const,
  };
}

export function findShowcaseListing(id: string) {
  const item = SHOWCASE_ITEMS.find((row) => row.id === id);
  return item ? toShowcaseListing(item) : null;
}

export interface ShowcaseQuery {
  q?: string;
  category?: string;
  condition?: string;
  productType?: string;
  country?: string;
  minPrice?: number;
  maxPrice?: number;
  sort?: string;
  limit: number;
  offset: number;
}

export function queryShowcase(query: ShowcaseQuery) {
  let rows = SHOWCASE_ITEMS.map(toShowcaseListing);
  const q = query.q?.trim().toLowerCase();
  if (q) {
    rows = rows.filter(
      (row) =>
        row.title.toLowerCase().includes(q) ||
        row.description.toLowerCase().includes(q),
    );
  }
  if (query.category) rows = rows.filter((row) => row.category === query.category);
  if (query.condition) rows = rows.filter((row) => row.condition === query.condition);
  if (query.productType) rows = rows.filter((row) => row.productType === query.productType);
  if (query.country) rows = rows.filter((row) => row.country === query.country);
  if (query.minPrice !== undefined && !Number.isNaN(query.minPrice)) {
    rows = rows.filter((row) => row.priceInPi >= query.minPrice!);
  }
  if (query.maxPrice !== undefined && !Number.isNaN(query.maxPrice)) {
    rows = rows.filter((row) => row.priceInPi <= query.maxPrice!);
  }
  if (query.sort === "price_asc") rows.sort((a, b) => a.priceInPi - b.priceInPi);
  else if (query.sort === "price_desc") rows.sort((a, b) => b.priceInPi - a.priceInPi);

  const total = rows.length;
  const listingsPage = rows.slice(query.offset, query.offset + query.limit);
  return { listings: listingsPage, total, limit: query.limit, offset: query.offset, showcase: true };
}

export function isMissingRelation(err: unknown): boolean {
  const msg = err instanceof Error ? `${err.message} ${String(err.cause ?? "")}` : String(err);
  return /does not exist|undefined_table|42P01|relation/i.test(msg);
}

/** Idempotent insert of the showcase seller and starter listings. */
export async function ensureShowcaseSeed(): Promise<void> {
  await db
    .insert(users)
    .values({
      id: SHOWCASE_SELLER_ID,
      piUid: SHOWCASE_PI_UID,
      username: SHOWCASE_USERNAME,
      bio: "Sample listings so BazaarNet is browsable before neighbors list. Not a real seller.",
      isVerified: true,
      trustScore: "5.00",
      totalSales: 0,
      country: "Global",
    })
    .onConflictDoNothing();

  await db
    .insert(listings)
    .values(
      SHOWCASE_ITEMS.map((item) => ({
        id: item.id,
        sellerId: SHOWCASE_SELLER_ID,
        title: item.title,
        description: item.description,
        priceInPi: item.priceInPi.toFixed(4),
        category: item.category,
        condition: item.condition,
        productType: item.productType,
        status: "active" as const,
        images: item.images,
        city: item.city,
        country: item.country,
        originCountry: item.country,
        allowOffers: false,
        isBoosted: false,
        isProSeller: false,
      })),
    )
    .onConflictDoNothing();
}

/** Active listings created by anyone other than the showcase seller. */
export async function countPioneerListings(): Promise<number> {
  const [{ value }] = await db
    .select({ value: sql<number>`count(*)::int` })
    .from(listings)
    .where(
      and(
        eq(listings.status, "active"),
        isNull(listings.deletedAt),
        ne(listings.sellerId, SHOWCASE_SELLER_ID),
      ),
    );
  return Number(value ?? 0);
}
