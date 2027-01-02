// Domain types mirroring the api-server JSON contract (camelCase).
// Timestamps are serialized as ISO strings over the wire.

export type UserRole = 'user' | 'admin'
export type ThemePreference = 'dark' | 'light'
export type JurisdictionMode = 'local' | 'global'

/** Logged-in user (GET /auth/me, /users/me) — passwordHash omitted. */
export interface SelfUser {
  id: string
  piUid: string | null
  username: string
  email: string | null
  avatarUrl: string | null
  bio: string | null
  walletAddress: string | null
  piWalletAddress: string | null
  isVerified: boolean
  isKycVerified: boolean
  role: UserRole
  isSuspended: boolean
  trustScore: number
  totalSales: number
  themePreference: ThemePreference
  jurisdictionMode: JurisdictionMode
  country: string | null
  createdAt: string
  updatedAt: string
}

/** Public profile subset (GET /users/:id). */
export interface PublicUser {
  id: string
  username: string
  avatarUrl: string | null
  bio: string | null
  trustScore: number
  totalSales: number
  isVerified: boolean
  isKycVerified: boolean
  createdAt: string
}

export type ListingCondition = 'new' | 'like_new' | 'good' | 'fair'
export type ProductType = 'physical' | 'digital' | 'service'
export type ListingStatus = 'draft' | 'active' | 'sold' | 'removed' | 'scheduled'

export interface Listing {
  id: string
  sellerId: string
  title: string
  description: string
  priceInPi: number
  category: string
  condition: ListingCondition
  productType: ProductType
  status: ListingStatus
  images: string[]
  locationLat: number | null
  locationLng: number | null
  city: string | null
  country: string | null
  originCountry: string | null
  allowOffers: boolean
  isBoosted: boolean
  isProSeller: boolean
  shippingCarrier: string | null
  scheduledFor: string | null
  deletedAt?: string | null
  createdAt: string
  updatedAt: string
  /** True for labeled community showcase samples, never a live Pioneer listing. */
  showcase?: boolean
  /** True for read-only preview sample listings (showcase fallback). */
  isSample?: boolean
  is_sample?: boolean
}

export type EscrowStatus =
  | 'pending'
  | 'funded'
  | 'shipped'
  | 'delivered'
  | 'released'
  | 'completed'
  | 'auto_released'
  | 'disputed'
  | 'cancelled'

export type ReleaseType = 'shipping' | 'local_meetup' | 'digital'

export interface EscrowMilestone {
  id: string
  title: string
  amountPi: number
  status: 'pending' | 'released'
  releasedAt?: string
}

export interface Escrow {
  id: string
  listingId: string
  buyerId: string
  sellerId: string
  amountPi: number
  platformFeePi: number
  status: EscrowStatus
  releaseType: ReleaseType
  piPaymentId: string | null
  piTxid: string | null
  shippingMethod: string | null
  shippingCarrier: string | null
  shippingAddressId: string | null
  trackingNumber: string | null
  deliveryProof: string | null
  meetupCode: string | null
  milestones: EscrowMilestone[] | null
  disputeReason: string | null
  notes: string | null
  autoReleaseAt: string | null
  releasedAt: string | null
  createdAt: string
  updatedAt: string
}

export interface Conversation {
  id: string
  listingId: string | null
  listingTitle?: string | null
  lastMessage: string | null
  lastMessageAt: string | null
  createdAt: string
  // Number of messages unread by the current user.
  unread: number
  // The other party, enriched by the list endpoint.
  otherUser: PublicUser | null
}

export interface Message {
  id: string
  conversationId: string
  senderId: string
  content: string
  isRead: boolean
  createdAt: string
}

export interface Notification {
  id: string
  userId: string
  type: string
  title: string
  body: string | null
  isRead: boolean
  metadata: Record<string, unknown> | null
  createdAt: string
}

export interface Review {
  id: string
  reviewerId: string
  revieweeId: string
  escrowId: string | null
  rating: number
  comment: string | null
  createdAt: string
  reviewer?: PublicUser
}

export interface Address {
  id: string
  userId: string
  fullName: string
  streetAddress: string
  city: string
  stateProvince: string | null
  postalCode: string | null
  countryCode: string
  phoneNumber: string | null
  isDefault: boolean
  createdAt: string
  updatedAt: string
}

export type ServiceRange = 'local' | 'regional' | 'international'

export interface ShippingCarrier {
  id: string
  name: string
  countryCode: string
  countryName: string | null
  serviceRange: ServiceRange
  websiteUrl: string
  logoUrl: string | null
  description: string | null
  isActive: boolean
  sortOrder: number
}

export interface ShippingDirectory {
  carriers: ShippingCarrier[]
  grouped: Record<ServiceRange, ShippingCarrier[]>
  disclaimer: string
}

export interface DashboardSummary {
  activeListings: number
  draftListings: number
  sales: number
  purchases: number
  activeEscrows: number
  revenuePi: number
  unreadNotifications: number
  unreadMessages: number
}

// ─── Request payloads ──────────────────────────────────────────────────────

export interface SignupBody {
  username: string
  password: string
  /** Pi SDK access token — verified server-side to gate signup to real Pioneers. */
  accessToken: string
  walletAddress?: string
}

export interface LoginBody {
  username: string
  password: string
}

export interface PiLoginBody {
  accessToken: string
  walletAddress?: string
}

export interface AuthResponse {
  token: string
  user: SelfUser
  isNewUser?: boolean
}

export interface UpdateProfileBody {
  username?: string
  bio?: string
  avatarUrl?: string
  email?: string
  walletAddress?: string
  themePreference?: ThemePreference
  jurisdictionMode?: JurisdictionMode
  country?: string
}

export interface ListingInput {
  title?: string
  description?: string
  priceInPi?: number
  category?: string
  condition?: ListingCondition
  productType?: ProductType
  status?: ListingStatus
  images?: string[]
  locationLat?: number
  locationLng?: number
  city?: string
  country?: string
  originCountry?: string
  allowOffers?: boolean
  shippingCarrier?: string
  scheduledFor?: string
}

export interface ListingQuery {
  q?: string
  category?: string
  condition?: ListingCondition
  productType?: ProductType
  country?: string
  sellerId?: string
  minPrice?: number
  maxPrice?: number
  sort?: 'recent' | 'price_asc' | 'price_desc' | 'title'
  limit?: number
  offset?: number
}

export interface ListingsPage {
  listings: Listing[]
  total: number
  limit: number
  offset: number
  /** True when the API is serving read-only preview sample listings. */
  showcase?: boolean
  showcaseFallback?: boolean
  /** Present on shop requests (sellerId): every category used by that shop's active listings. */
  categories?: string[]
}

export interface CreateEscrowBody {
  listingId: string
  releaseType?: ReleaseType
  shippingAddressId?: string
  shippingMethod?: string
  milestones?: { title: string; amountPi: number }[]
}

export interface CreateAddressBody {
  fullName: string
  streetAddress: string
  city: string
  stateProvince?: string
  postalCode?: string
  countryCode: string
  phoneNumber?: string
  isDefault?: boolean
}

export interface RequestUploadBody {
  name: string
  size: number
  contentType: string
}

export interface RequestUploadResponse {
  uploadURL: string
  objectPath: string
  metadata?: Record<string, unknown>
}

/** Local working draft for the create-listing flow (mirrors ListingInput). */
export interface ListingDraft {
  serverId: string | null
  title: string
  description: string
  priceInPi: number
  category: string
  condition: ListingCondition
  productType: ProductType
  images: string[]
  city: string
  country: string
  allowOffers: boolean
  shippingCarrier: string | null
}

// ─── Favorites ────────────────────────────────────────────────────────────────

export interface FavoriteEntry {
  id: string
  listingId: string
  createdAt: string
  listing: Listing
}

export interface FavoritesPage {
  favorites: FavoriteEntry[]
}

export interface ToggleFavoriteResponse {
  favorited: boolean
}

export const EMPTY_DRAFT: ListingDraft = {
  serverId: null,
  title: '',
  description: '',
  priceInPi: 0,
  category: '',
  condition: 'good',
  productType: 'physical',
  images: [],
  city: '',
  country: '',
  allowOffers: true,
  shippingCarrier: null,
}

// ─── Marketplace 8 Features Types ─────────────────────────────────────────────

export interface SellerBadge {
  username: string
  isVerified: boolean
  isKycVerified: boolean
  verifiedPioneer: boolean
  trustScore: number
  reviewCount: number
}

export interface EscrowReview {
  id: string
  reviewerId: string
  revieweeId: string
  escrowId: string | null
  reviewerRole: 'buyer' | 'seller'
  rating: number
  comment: string | null
  sellerResponse: string | null
  sellerRespondedAt: string | null
  createdAt: string
  updatedAt: string
}

export interface SavedSearch {
  id: string
  userId: string
  query: string
  category: string | null
  maxPricePi: number | null
  notifyEnabled: boolean
  createdAt: string
  updatedAt: string
}

export interface RecentlyViewedItem {
  listingId: string
  viewedAt: string
  listing: Listing
}

export interface PersonalizedDiscoveryResponse {
  personalized: boolean
  recentlyViewed: RecentlyViewedItem[]
  topCategories: string[]
  categoryRows: { category: string; listings: Listing[] }[]
}

export interface ListingShareCard {
  listingId: string
  title: string
  status?: ListingStatus
  description?: string
  showcase?: boolean
  priceInPi: number
  priceFormatted: string
  sellerUsername: string
  isVerifiedSeller: boolean
  category: string
  canonicalUrl: string
  firesideText: string
  ogMeta: {
    title: string
    description: string
    image: string | null
    url: string
    type: string
  }
}

export interface SellerListingAnalytics {
  listingId: string
  title: string
  category: string
  status: ListingStatus
  views: number
  saves: number
  orders: number
  completedOrders: number
  conversionRate: number
  revenuePi: string
  netPayoutPi: string
}

export interface SellerAnalyticsResponse {
  totalViews: number
  totalSaves: number
  totalOrders: number
  completedOrders: number
  conversionRate: number
  totalRevenuePi: string
  platformFeesPi: string
  netPayoutPi: string
  listings: SellerListingAnalytics[]
}

export type DisputeStatus =
  | 'open'
  | 'evidence_requested'
  | 'under_review'
  | 'resolved_buyer'
  | 'resolved_seller'
  | 'closed'

export type DisputeReasonCode =
  | 'item_not_received'
  | 'item_not_as_described'
  | 'damaged_in_transit'
  | 'counterfeit_or_prohibited'
  | 'seller_unresponsive'
  | 'buyer_unresponsive'
  | 'other'

export interface Dispute {
  id: string
  escrowId: string
  openedBy: string
  reasonCode: DisputeReasonCode | string
  description: string
  status: DisputeStatus
  resolutionNote: string | null
  resolvedBy: string | null
  resolvedAt: string | null
  createdAt: string
  updatedAt: string
}

export interface DisputeEvidence {
  id: string
  disputeId: string
  submittedBy: string
  evidenceType: string
  fileUrl: string
  caption: string | null
  createdAt: string
}

export interface DisputeTimelineEvent {
  id: string
  disputeId: string
  actorId: string | null
  eventType: string
  summary: string
  createdAt: string
}

// ─── Portable Support & Feedback Hub ─────────────────────────────────────────

export type SupportItemKind = 'bug' | 'feature' | 'ticket'
export type SupportItemVisibility = 'public' | 'private'
export type SupportItemStatus = 'open' | 'triaged' | 'in_progress' | 'resolved' | 'closed'

export interface SupportItem {
  id: string
  userId: string
  kind: SupportItemKind
  visibility: SupportItemVisibility
  title: string
  description: string
  category: string
  status: SupportItemStatus
  upvoteCount: number
  hasUpvoted: boolean
  adminNote: string | null
  triagedAt: string | null
  createdAt: string
  updatedAt: string
}

export interface SupportComment {
  id: string
  itemId: string
  authorId: string | null
  isAdmin: boolean
  body: string
  createdAt: string
}

// ─── Non-Custodial Seller / Listing Add-Ons ──────────────────────────────────

export type SellerAddonCode = 'featured_boost_7d' | 'pro_seller_monthly'
export type SellerAddonRail = 'pi_u2a' | 'pipeg' | 'simulated'
export type SellerAddonStatus = 'pending' | 'active' | 'expired' | 'canceled'

export interface SellerAddonCatalogItem {
  code: SellerAddonCode
  name: string
  description: string
  amountPi: string
  /** Live USD-pegged price in Pi from PegPay (falls back to amountPi when no rate). */
  pricePi?: string
  usdPegged?: boolean
  rateSource?: 'pegpay' | 'last-known' | 'catalog' | 'unavailable'
  durationDays: number
  requiresListing: boolean
  nonCustodial: true
}

export interface SellerAddonOrder {
  id: string
  sellerId: string
  listingId: string | null
  addonCode: SellerAddonCode | string
  addonName: string
  amountPi: string
  paymentRail: SellerAddonRail | string
  paymentId: string
  status: SellerAddonStatus | string
  expiresAt: string | null
  nonCustodial: true
  createdAt: string
  updatedAt: string
}
