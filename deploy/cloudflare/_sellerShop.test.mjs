import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildShopSellerHeader,
  buildShopShareText,
  isValidSellerId,
  selectActiveSellerListings,
  sellerHasProStorefront,
  shareShopLink,
  shopPath,
  shopShareUrl,
} from '../../artifacts/pibazaar/src/lib/sellerShop.ts'

const seller = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const other = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'

function listing(overrides = {}) {
  return {
    id: 'l1',
    sellerId: seller,
    title: 'Lamp',
    description: '',
    priceInPi: 3,
    category: 'Home',
    condition: 'good',
    productType: 'physical',
    status: 'active',
    images: [],
    locationLat: null,
    locationLng: null,
    city: null,
    country: null,
    originCountry: null,
    allowOffers: true,
    isBoosted: false,
    isProSeller: false,
    shippingCarrier: null,
    scheduledFor: null,
    createdAt: '',
    updatedAt: '',
    ...overrides,
  }
}

test('shop URLs use the public bazaarnet-app.pages.dev origin and /shop/:sellerId', () => {
  assert.equal(shopPath(seller), '/shop/' + seller)
  assert.equal(shopShareUrl(seller), 'https://bazaarnet-app.pages.dev/shop/' + seller)
  assert.equal(isValidSellerId(seller), true)
  assert.equal(isValidSellerId('../admin'), false)
  assert.equal(isValidSellerId(''), false)
  assert.equal(isValidSellerId('a b'), false)
})

test('storefront keeps only this seller\'s active listings', () => {
  const rows = [
    listing({ id: 'a' }),
    listing({ id: 'b', status: 'sold' }),
    listing({ id: 'c', status: 'draft' }),
    listing({ id: 'd', deletedAt: '2026-01-01' }),
    listing({ id: 'e', sellerId: other }),
    listing({ id: 'f', isProSeller: true }),
  ]
  assert.deepEqual(selectActiveSellerListings(rows, seller).map((l) => l.id), ['a', 'f'])
  assert.deepEqual(selectActiveSellerListings(null, seller), [])
  assert.equal(sellerHasProStorefront(selectActiveSellerListings(rows, seller)), true)
  assert.equal(sellerHasProStorefront([listing()]), false)
})

test('shop header prefers the public profile, then listing detail seller, then seller badge', () => {
  const profile = buildShopSellerHeader(seller, { username: 'maya', bio: ' Local crafts ', totalSales: 4, isVerified: true }, null, [])
  assert.equal(profile.username, 'maya')
  assert.equal(profile.bio, 'Local crafts')
  assert.equal(profile.totalSales, 4)
  assert.equal(profile.isVerified, true)

  const detail = buildShopSellerHeader(seller, null, { username: 'Community Showcase', bio: 'Sample listings' }, [])
  assert.equal(detail.username, 'Community Showcase')
  assert.equal(detail.bio, 'Sample listings')

  const badge = buildShopSellerHeader(seller, null, null, [listing({ sellerBadge: { username: 'kyle', trustScore: 4.5, isVerified: true } })])
  assert.equal(badge.username, 'kyle')
  assert.equal(badge.trustScore, 4.5)
  assert.equal(badge.bio, null)

  assert.equal(buildShopSellerHeader(seller, null, null, []).username, 'Pioneer')
})

test('share uses navigator.share with the clean shop URL and falls back to clipboard', async () => {
  const shared = []
  assert.equal(
    await shareShopLink(seller, 'maya', 2, { share: async (d) => { shared.push(d) } }),
    'shared',
  )
  assert.equal(shared[0].url, 'https://bazaarnet-app.pages.dev/shop/' + seller)
  assert.match(shared[0].text, /2 active listings/)

  const copied = []
  assert.equal(
    await shareShopLink(seller, 'maya', 1, {
      share: async () => { throw new Error('share failed') },
      writeText: async (t) => { copied.push(t) },
    }),
    'copied',
  )
  assert.ok(copied[0].includes('https://bazaarnet-app.pages.dev/shop/' + seller))
  assert.match(buildShopShareText('maya', 1), /1 active listing\b/)

  const abort = new Error('cancel')
  abort.name = 'AbortError'
  assert.equal(await shareShopLink(seller, 'maya', 1, { share: async () => { throw abort } }), 'cancelled')
  assert.equal(await shareShopLink(seller, 'maya', 1, {}), 'failed')
})
