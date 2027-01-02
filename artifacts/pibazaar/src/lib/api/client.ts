// Self-contained typed API client for the BazaarNet Express backend.
// All requests go through the dev proxy at `/api/*` (→ localhost:8080).
// Auth is a Bearer JWT persisted in localStorage.

import type {
  AuthResponse,
  SelfUser,
  PublicUser,
  Listing,
  ListingInput,
  ListingQuery,
  ListingsPage,
  Escrow,
  Conversation,
  Message,
  Notification,
  Review,
  Address,
  ShippingDirectory,
  DashboardSummary,
  PiLoginBody,
  UpdateProfileBody,
  CreateEscrowBody,
  CreateAddressBody,
  RequestUploadBody,
  RequestUploadResponse,
  ServiceRange,
  FavoritesPage,
  ToggleFavoriteResponse,
} from './types'

const API_BASE = '/api'
const TOKEN_KEY = 'pibazaar-token'

// ─── Token storage ─────────────────────────────────────────────────────────

let memoryToken: string | null = null
type TokenListener = (token: string | null) => void
const tokenListeners = new Set<TokenListener>()

export function getToken(): string | null {
  if (memoryToken !== null) return memoryToken
  if (typeof window === 'undefined') return null
  memoryToken = window.localStorage.getItem(TOKEN_KEY)
  return memoryToken
}

export function setToken(token: string | null): void {
  memoryToken = token
  if (typeof window !== 'undefined') {
    if (token) window.localStorage.setItem(TOKEN_KEY, token)
    else window.localStorage.removeItem(TOKEN_KEY)
  }
  for (const listener of tokenListeners) listener(token)
}

export function onTokenChange(listener: TokenListener): () => void {
  tokenListeners.add(listener)
  return () => tokenListeners.delete(listener)
}

// ─── Error type ────────────────────────────────────────────────────────────

export class ApiError extends Error {
  readonly status: number
  readonly data: unknown
  constructor(status: number, message: string, data: unknown) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.data = data
  }
}

// ─── Core request ──────────────────────────────────────────────────────────

interface RequestOptions {
  method?: string
  body?: unknown
  query?: Record<string, string | number | boolean | undefined | null>
  auth?: boolean
  signal?: AbortSignal
  cache?: RequestCache
}

function buildUrl(path: string, query?: RequestOptions['query']): string {
  let url = `${API_BASE}${path}`
  if (query) {
    const params = new URLSearchParams()
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== null && value !== '') {
        params.set(key, String(value))
      }
    }
    const qs = params.toString()
    if (qs) url += `?${qs}`
  }
  return url
}

export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, query, auth = false, signal, cache } = options
  const headers: Record<string, string> = {}

  if (body !== undefined) headers['Content-Type'] = 'application/json'

  const token = getToken()
  if ((auth || token) && token) headers['Authorization'] = `Bearer ${token}`

  const res = await fetch(buildUrl(path, query), {
    method,
    headers,
    credentials: 'include',
    ...(cache ? { cache } : {}),
    body: body !== undefined ? JSON.stringify(body) : undefined,
    signal,
  })

  const isJson = res.headers.get('content-type')?.includes('application/json')
  const payload = isJson ? await res.json().catch(() => null) : await res.text().catch(() => null)

  if (!res.ok) {
    const message =
      (payload && typeof payload === 'object' && 'error' in payload
        ? String((payload as { error: unknown }).error)
        : typeof payload === 'string' && payload
          ? payload
          : `Request failed (${res.status})`)
    // A 401 means our token is stale — clear it so the UI can re-auth.
    if (res.status === 401) setToken(null)
    throw new ApiError(res.status, message, payload)
  }

  // A successful response that is not JSON (e.g. an HTML page served when the
  // API host is unavailable) must be treated as a failure, otherwise callers
  // read undefined fields and show misleading empty states or crash.
  if (!isJson) {
    throw new ApiError(
      res.status,
      'The marketplace API is temporarily unavailable. Please try again shortly.',
      payload,
    )
  }

  return payload as T
}

// ─── Auth ──────────────────────────────────────────────────────────────────

export const authApi = {
  pi: (body: PiLoginBody, opts?: { link?: boolean }) =>
    request<AuthResponse>('/auth/pi', { method: 'POST', body, auth: !!opts?.link }),
  logout: () => request<{ ok: true }>('/auth/logout', { method: 'POST' }),
  me: () => request<{ user: SelfUser }>('/auth/me', { auth: true }),
}

// ─── Users ─────────────────────────────────────────────────────────────────

export const usersApi = {
  me: () => request<{ user: SelfUser }>('/users/me', { auth: true }),
  updateMe: (body: UpdateProfileBody) =>
    request<{ user: SelfUser }>('/users/me', { method: 'PATCH', body, auth: true }),
  myListings: (status?: string) =>
    request<{ listings: Listing[] }>('/users/me/listings', { query: { status }, auth: true }),
  dashboard: () =>
    request<DashboardSummary>('/users/me/dashboard', { auth: true }),
  get: (id: string) => request<{ user: PublicUser }>(`/users/${id}`),
  listings: (id: string) => request<{ listings: Listing[] }>(`/users/${id}/listings`),
  reviews: (id: string) => request<{ reviews: Review[] }>(`/users/${id}/reviews`),
}

// ─── Listings ──────────────────────────────────────────────────────────────

export const listingsApi = {
  list: (query?: ListingQuery) =>
    request<ListingsPage>('/listings', { query: query as RequestOptions['query'] }),
  get: (id: string) =>
    request<{ listing: Listing; seller: PublicUser }>(`/listings/${id}`),
  create: (body: ListingInput) =>
    request<{ listing: Listing }>('/listings', { method: 'POST', body, auth: true }),
  update: (id: string, body: ListingInput) =>
    request<{ listing: Listing }>(`/listings/${id}`, { method: 'PATCH', body, auth: true }),
  remove: (id: string) =>
    request<{ ok: true }>(`/listings/${id}`, { method: 'DELETE', auth: true }),
}

// ─── Escrow ────────────────────────────────────────────────────────────────

export const escrowApi = {
  list: (role?: 'buyer' | 'seller') =>
    request<{ escrows: Escrow[] }>('/escrow', { query: { role }, auth: true }),
  get: (id: string) => request<{ escrow: Escrow }>(`/escrow/${id}`, { auth: true }),
  create: (body: CreateEscrowBody) =>
    request<{ escrow: Escrow }>('/escrow', { method: 'POST', body, auth: true }),
  approve: (id: string, paymentId: string) =>
    request<{ escrow: Escrow }>(`/escrow/${id}/approve`, { method: 'POST', body: { paymentId }, auth: true }),
  complete: (id: string, paymentId: string, txid: string) =>
    request<{ escrow: Escrow }>(`/escrow/${id}/complete`, { method: 'POST', body: { paymentId, txid }, auth: true }),
  ship: (id: string, body: { trackingNumber?: string; carrier?: string }) =>
    request<{ escrow: Escrow }>(`/escrow/${id}/ship`, { method: 'POST', body, auth: true }),
  deliver: (id: string) =>
    request<{ escrow: Escrow }>(`/escrow/${id}/deliver`, { method: 'POST', auth: true }),
  confirm: (id: string) =>
    request<{ escrow: Escrow }>(`/escrow/${id}/confirm`, { method: 'POST', auth: true }),
  meetupCode: (id: string) =>
    request<{ code: string }>(`/escrow/${id}/meetup-code`, { auth: true }),
  meetupRelease: (id: string, code: string) =>
    request<{ escrow: Escrow }>(`/escrow/${id}/meetup/release`, { method: 'POST', body: { code }, auth: true }),
  releaseMilestone: (id: string, milestoneId: string) =>
    request<{ escrow: Escrow }>(`/escrow/${id}/milestones/${milestoneId}/release`, { method: 'POST', auth: true }),
  dispute: (id: string, reason?: string) =>
    request<{ escrow: Escrow }>(`/escrow/${id}/dispute`, { method: 'POST', body: { reason }, auth: true }),
  cancel: (id: string) =>
    request<{ escrow: Escrow }>(`/escrow/${id}/cancel`, { method: 'POST', auth: true }),
}

// ─── Conversations ─────────────────────────────────────────────────────────

export const conversationsApi = {
  list: () => request<{ conversations: Conversation[] }>('/conversations', { auth: true }),
  create: (body: { recipientId: string; listingId?: string; content: string }) =>
    request<{ conversationId: string; message: Message }>('/conversations', { method: 'POST', body, auth: true }),
  messages: (id: string, query?: { limit?: number; before?: string }) =>
    request<{ messages: Message[] }>(`/conversations/${id}/messages`, { query, auth: true }),
  sendMessage: (id: string, content: string) =>
    request<{ message: Message }>(`/conversations/${id}/messages`, { method: 'POST', body: { content }, auth: true }),
}

// ─── Notifications ─────────────────────────────────────────────────────────

export const notificationsApi = {
  list: () => request<{ notifications: Notification[]; unread: number }>('/notifications', { auth: true }),
  readAll: () => request<{ ok: true }>('/notifications/read-all', { method: 'POST', auth: true }),
  read: (id: string) => request<{ ok: true }>(`/notifications/${id}/read`, { method: 'POST', auth: true }),
}

// ─── Reviews ───────────────────────────────────────────────────────────────

export const reviewsApi = {
  create: (body: { escrowId: string; rating: number; comment?: string }) =>
    request<{ review: Review }>('/reviews', { method: 'POST', body, auth: true }),
}

// ─── Addresses ─────────────────────────────────────────────────────────────

export const addressesApi = {
  list: () => request<{ addresses: Address[] }>('/addresses', { auth: true }),
  create: (body: CreateAddressBody) =>
    request<{ address: Address }>('/addresses', { method: 'POST', body, auth: true }),
  update: (id: string, body: Partial<CreateAddressBody>) =>
    request<{ address: Address }>(`/addresses/${id}`, { method: 'PATCH', body, auth: true }),
  remove: (id: string) =>
    request<{ ok: true }>(`/addresses/${id}`, { method: 'DELETE', auth: true }),
}

// ─── Shipping directory ────────────────────────────────────────────────────

export const shippingApi = {
  carriers: (params?: { country?: string; serviceRange?: ServiceRange }) =>
    request<ShippingDirectory>('/shipping/carriers', { query: params }),
}

// ─── Storage ───────────────────────────────────────────────────────────────

export const storageApi = {
  requestUploadUrl: (body: RequestUploadBody) =>
    request<RequestUploadResponse>('/storage/uploads/request-url', { method: 'POST', body, auth: true }),
}

// ─── Favorites ──────────────────────────────────────────────────────

export const favoritesApi = {
  list: () => request<FavoritesPage>('/favorites', { auth: true }),
  toggle: (listingId: string) =>
    request<ToggleFavoriteResponse>(`/favorites/${listingId}`, { method: 'POST', auth: true }),
}

/** Upload a file to object storage and return its public objectPath. */
export async function uploadFile(file: File | Blob, name: string): Promise<string> {
  const { uploadURL, objectPath } = await storageApi.requestUploadUrl({
    name,
    size: file.size,
    contentType: file.type || 'application/octet-stream',
  })
  const res = await fetch(uploadURL, {
    method: 'PUT',
    headers: { 'Content-Type': file.type || 'application/octet-stream' },
    body: file,
  })
  if (!res.ok) throw new ApiError(res.status, `Upload failed (${res.status})`, null)
  return objectPath
}

// ─── Marketplace 8 Features APIs ───────────────────────────────────────────

import type {
  SellerBadge,
  EscrowReview,
  SavedSearch,
  RecentlyViewedItem,
  PersonalizedDiscoveryResponse,
  ListingShareCard,
  SellerAnalyticsResponse,
  Dispute,
  DisputeEvidence,
  DisputeTimelineEvent,
  DisputeReasonCode,
} from './types'

export const marketplaceFeaturesApi = {
  // Feature 1: Reviews & Verified Pioneer badges
  listUserReviews: (userId: string) =>
    request<{ reviews: EscrowReview[]; summary: SellerBadge | null }>(`/users/${userId}/reviews`),
  createEscrowReview: (escrowId: string, body: { rating: number; comment?: string }) =>
    request<{ review: EscrowReview; trustScore: number; reviewCount: number }>(`/escrow/${escrowId}/reviews`, {
      method: 'POST',
      body,
      auth: true,
    }),
  respondToReview: (reviewId: string, response: string) =>
    request<{ review: EscrowReview }>(`/reviews/${reviewId}/response`, {
      method: 'POST',
      body: { response },
      auth: true,
    }),

  // Feature 2: Saved searches
  listSavedSearches: () =>
    request<{ savedSearches: SavedSearch[] }>('/saved-searches', { auth: true }),
  createSavedSearch: (body: { query?: string; category?: string; maxPricePi?: number; notifyEnabled?: boolean }) =>
    request<{ savedSearch: SavedSearch }>('/saved-searches', { method: 'POST', body, auth: true }),
  deleteSavedSearch: (id: string) =>
    request<{ ok: true }>(`/saved-searches/${id}`, { method: 'DELETE', auth: true }),

  // Feature 3: Recently viewed & personalized discovery
  recordListingView: (listingId: string) =>
    request<{ ok: true; listingId: string; trackedForUser: boolean }>(`/listings/${listingId}/view`, {
      method: 'POST',
    }),
  getRecentlyViewed: () =>
    request<{ items: RecentlyViewedItem[] }>('/users/me/recently-viewed', { auth: true }),
  getPersonalizedDiscovery: () =>
    request<PersonalizedDiscoveryResponse>('/discovery/personalized'),

  // Feature 4: Photo proof of delivery & buyer confirmation
  submitDeliveryProof: (orderId: string, body: { proofUrls: string[]; note?: string }) =>
    request<{ escrow: Escrow }>(`/orders/${orderId}/delivery-proof`, {
      method: 'POST',
      body,
      auth: true,
    }),
  confirmOrderDelivery: (orderId: string, body: { confirmed: boolean; requireDeliveryProof?: boolean } = { confirmed: true }) =>
    request<{ escrow: Escrow }>(`/orders/${orderId}/confirm`, {
      method: 'POST',
      body,
      auth: true,
    }),

  // Feature 5: Listing/order messaging threads
  listConversationsByContext: (params?: { listingId?: string; escrowId?: string }) =>
    request<{ conversations: Conversation[] }>('/conversations', { query: params, auth: true }),
  createContextualConversation: (body: { recipientId: string; content: string; listingId?: string; escrowId?: string }) =>
    request<{ conversationId: string; conversation: Conversation; message: Message }>('/conversations', {
      method: 'POST',
      body,
      auth: true,
    }),

  // Feature 6: Shareable listing card
  getListingShareCard: (listingId: string, signal?: AbortSignal) =>
    request<{ shareCard: ListingShareCard }>(`/listings/${listingId}/share-card`, { cache: 'no-store', signal }),

  // Feature 7: Seller analytics
  getSellerAnalytics: () =>
    request<SellerAnalyticsResponse>('/seller/analytics', { auth: true }),

  // Feature 8: Structured disputes
  listDisputes: (status?: string) =>
    request<{ disputes: Dispute[] }>('/disputes', { query: status ? { status } : undefined, auth: true }),
  createDispute: (body: { escrowId: string; reasonCode: DisputeReasonCode; description: string }) =>
    request<{ dispute: Dispute; timeline: DisputeTimelineEvent[] }>('/disputes', {
      method: 'POST',
      body,
      auth: true,
    }),
  getDisputeDetail: (id: string) =>
    request<{ dispute: Dispute; escrow: Escrow | null; evidence: DisputeEvidence[]; timeline: DisputeTimelineEvent[] }>(
      `/disputes/${id}`,
      { auth: true },
    ),
  addDisputeEvidence: (id: string, body: { evidenceType: string; fileUrl: string; caption?: string }) =>
    request<{ evidence: DisputeEvidence; timelineEvent: DisputeTimelineEvent | null }>(`/disputes/${id}/evidence`, {
      method: 'POST',
      body,
      auth: true,
    }),
  resolveDispute: (id: string, body: { resolution: string; resolutionNote: string }) =>
    request<{ dispute: Dispute; timelineEvent: DisputeTimelineEvent | null }>(`/disputes/${id}/resolve`, {
      method: 'POST',
      body,
      auth: true,
    }),
}

// ─── PegPay optional settlement rail ────────────────────────────────────────

export type PegPayMode = 'live' | 'simulated'

export interface PegPayBreakdown {
  itemPricePi: string
  buyerFeePi: string
  buyerTotalPi: string
  platformFeePi: string
  sellerPayoutPi: string
  listingFeePi: string
  currency: 'PI'
  terms: string
}

export interface PegPayPayment {
  paymentId: string
  status: 'initiated' | 'completed' | string
  amountPi: string
  listingId: string | null
  escrowId: string | null
  txid: string | null
  rail: 'pipeg'
  mode: PegPayMode
}

export interface PegPayStatusResponse {
  rail: 'pipeg'
  mode: PegPayMode
  simulated: boolean
  settlement: 'pi_denominated'
}

export interface PegPayQuoteResponse {
  rail: 'pipeg'
  mode: PegPayMode
  simulated: boolean
  quoteId: string
  paymentId: string
  listingId: string
  breakdown: PegPayBreakdown
}

export interface PegPaySettlementResponse {
  rail: 'pipeg'
  mode: PegPayMode
  simulated: boolean
  idempotent: boolean
  payment: PegPayPayment
  escrow: Escrow | null
  breakdown?: PegPayBreakdown
}

export const pegpayApi = {
  getStatus: () => request<PegPayStatusResponse>('/payments/pegpay'),
  getQuote: (listingId: string) =>
    request<PegPayQuoteResponse>('/payments/pegpay/quote', { query: { listingId }, auth: true }),
  initiate: (listingId: string) =>
    request<PegPaySettlementResponse>('/payments/pegpay/initiate', {
      method: 'POST',
      body: { listingId },
      auth: true,
    }),
  confirm: (paymentId: string, txid?: string) =>
    request<PegPaySettlementResponse>('/payments/pegpay/confirm', {
      method: 'POST',
      body: txid ? { paymentId, txid } : { paymentId },
      auth: true,
    }),
}

import type {
  SupportItem,
  SupportItemKind,
  SupportItemVisibility,
  SupportComment,
  SellerAddonCatalogItem,
  SellerAddonOrder,
  SellerAddonCode,
  SellerAddonRail,
} from './types'

export const supportApi = {
  listItems: (params?: { kind?: SupportItemKind; scope?: 'public' | 'mine'; visibility?: SupportItemVisibility }) =>
    request<{ items: SupportItem[]; boardAvailable?: boolean }>('/support/items', {
      query: params,
      auth: params?.scope === 'mine' || params?.visibility === 'private',
    }),
  getItem: (id: string) =>
    request<{ item: SupportItem; comments: SupportComment[] }>(`/support/items/${encodeURIComponent(id)}`, { auth: true }),
  createItem: (body: {
    kind: SupportItemKind
    visibility?: SupportItemVisibility
    title: string
    description: string
    category?: string
  }) =>
    request<{ item: SupportItem }>('/support/items', {
      method: 'POST',
      body,
      auth: true,
    }),
  toggleUpvote: (id: string) =>
    request<{ upvoted: boolean; upvoteCount: number }>(`/support/items/${encodeURIComponent(id)}/upvote`, {
      method: 'POST',
      auth: true,
    }),
  addComment: (id: string, body: string) =>
    request<{ comment: SupportComment }>(`/support/items/${encodeURIComponent(id)}/comments`, {
      method: 'POST',
      body: { body },
      auth: true,
    }),
}

export const sellerAddonsApi = {
  getCatalog: () =>
    request<{
      addons: SellerAddonCatalogItem[]
      nonCustodial: true
      currency: 'PI'
      disclosure: string
      quoteProvider?: 'pegpay'
      rateSource?: string
      quotedAt?: string
      expiresAt?: string | null
    }>('/seller/addons/catalog'),
  listOrders: () =>
    request<{ orders: SellerAddonOrder[]; nonCustodial: true }>('/seller/addons', { auth: true }),
  purchase: (body: {
    addonCode: SellerAddonCode
    listingId?: string
    paymentRail?: SellerAddonRail
    paymentId?: string
  }) =>
    request<{
      idempotent: boolean
      simulated: boolean
      nonCustodial: true
      order: SellerAddonOrder
    }>('/seller/addons/purchase', {
      method: 'POST',
      body,
      auth: true,
    }),
}
