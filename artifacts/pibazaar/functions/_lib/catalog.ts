/** Community showcase catalog for Cloudflare Pages Functions. Keep ids in sync with the API seed. */

export const SHOWCASE_SELLER_ID = "11111111-1111-4111-8111-111111111111";

const photo = (id: string) =>
  `https://images.unsplash.com/${id}?auto=format&fit=crop&w=900&q=80`;

export interface ShowcaseItem {
  id: string;
  title: string;
  description: string;
  priceInPi: number;
  category: string;
  condition: string;
  productType: string;
  images: string[];
  city: string;
  country: string;
}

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

const CREATED = "2026-06-01T12:00:00.000Z";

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
    status: "active",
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
    createdAt: CREATED,
    updatedAt: CREATED,
    showcase: true,
  };
}

export function queryShowcase(url: URL) {
  const q = (url.searchParams.get("q") ?? "").trim().toLowerCase();
  const category = url.searchParams.get("category") ?? "";
  const condition = url.searchParams.get("condition") ?? "";
  const productType = url.searchParams.get("productType") ?? "";
  const country = url.searchParams.get("country") ?? "";
  const sort = url.searchParams.get("sort") ?? "recent";
  const limit = Math.min(Number(url.searchParams.get("limit") || 30) || 30, 100);
  const offset = Math.max(Number(url.searchParams.get("offset") || 0) || 0, 0);
  const minPrice = url.searchParams.get("minPrice");
  const maxPrice = url.searchParams.get("maxPrice");

  let rows = SHOWCASE_ITEMS.map(toShowcaseListing);
  if (q) {
    rows = rows.filter(
      (row) =>
        row.title.toLowerCase().includes(q) ||
        row.description.toLowerCase().includes(q),
    );
  }
  if (category) rows = rows.filter((row) => row.category === category);
  if (condition) rows = rows.filter((row) => row.condition === condition);
  if (productType) rows = rows.filter((row) => row.productType === productType);
  if (country) rows = rows.filter((row) => row.country === country);
  if (minPrice) rows = rows.filter((row) => row.priceInPi >= Number(minPrice));
  if (maxPrice) rows = rows.filter((row) => row.priceInPi <= Number(maxPrice));
  if (sort === "price_asc") rows.sort((a, b) => a.priceInPi - b.priceInPi);
  if (sort === "price_desc") rows.sort((a, b) => b.priceInPi - a.priceInPi);

  return {
    listings: rows.slice(offset, offset + limit),
    total: rows.length,
    limit,
    offset,
    showcase: true,
  };
}

export function findShowcase(id: string) {
  const item = SHOWCASE_ITEMS.find((row) => row.id === id);
  return item ? toShowcaseListing(item) : null;
}

export function showcaseSeller() {
  return {
    id: SHOWCASE_SELLER_ID,
    username: "Community Showcase",
    avatarUrl: null,
    bio: "Sample listings so BazaarNet is browsable before neighbors list. Not a real seller.",
    trustScore: 5,
    totalSales: 0,
    isVerified: true,
    isKycVerified: false,
    createdAt: CREATED,
  };
}
