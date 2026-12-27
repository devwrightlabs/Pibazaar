import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { coachListing } from '../../artifacts/pibazaar/src/lib/listingCoach.ts'
import {
  filterAndSortSellerListings,
  findNewSinceLastVisit,
  searchSellerListings,
  sortSellerListings,
} from '../../artifacts/pibazaar/src/lib/shopBrowse.ts'

function listing(id, overrides = {}) {
  return {
    id,
    sellerId: 's1',
    title: 'Item ' + id,
    description: '',
    priceInPi: 1,
    category: 'Home',
    condition: 'good',
    status: 'active',
    images: [],
    createdAt: '2026-12-01T00:00:00Z',
    ...overrides,
  }
}

test('shop search matches title, description, and category within the seller listings', () => {
  const items = [
    listing('1', { title: 'Vintage Lamp', description: 'brass base' }),
    listing('2', { title: 'Oak Chair', category: 'Furniture' }),
    listing('3', { title: 'Blue Mug', description: 'ceramic lamp shade not included' }),
  ]
  assert.deepEqual(searchSellerListings(items, 'lamp').map((l) => l.id), ['1', '3'])
  assert.deepEqual(searchSellerListings(items, 'oak furniture').map((l) => l.id), ['2'])
  assert.equal(searchSellerListings(items, '   ').length, 3)
  assert.equal(searchSellerListings(items, 'zzz').length, 0)
})

test('shop sort orders by price, title, and newest', () => {
  const items = [
    listing('a', { title: 'banana', priceInPi: 5, createdAt: '2026-12-03T00:00:00Z' }),
    listing('b', { title: 'Apple', priceInPi: 9, createdAt: '2026-12-01T00:00:00Z' }),
    listing('c', { title: 'cherry', priceInPi: 2, createdAt: '2026-12-05T00:00:00Z' }),
  ]
  assert.deepEqual(sortSellerListings(items, 'price_asc').map((l) => l.id), ['c', 'a', 'b'])
  assert.deepEqual(sortSellerListings(items, 'price_desc').map((l) => l.id), ['b', 'a', 'c'])
  assert.deepEqual(sortSellerListings(items, 'title').map((l) => l.id), ['b', 'a', 'c'])
  assert.deepEqual(sortSellerListings(items, 'recent').map((l) => l.id), ['c', 'a', 'b'])
  assert.deepEqual(items.map((l) => l.id), ['a', 'b', 'c'])
  assert.deepEqual(filterAndSortSellerListings(items, 'a', 'price_asc').map((l) => l.id), ['a', 'b'])
})

test('new-since-last-visit only flags unseen listings after a previous visit', () => {
  const items = [listing('1'), listing('2')]
  assert.deepEqual(findNewSinceLastVisit(items, null), [])
  assert.deepEqual(findNewSinceLastVisit(items, ['1']), ['2'])
})

test('listing coach gives concrete tips for weak drafts and praises strong ones', () => {
  const weak = coachListing({ title: 'STUFF', description: 'nice', priceInPi: 0, category: '', condition: '', images: [] })
  assert.equal(weak.grade, 'Needs work')
  assert.ok(weak.tips.some((t) => t.id === 'photos-none'))
  assert.ok(weak.tips.some((t) => t.id === 'price-missing'))
  const caps = coachListing({ title: 'SONY HEADPHONES BLACK', description: 'Used, good condition, includes case and cable, works perfectly fine today.', priceInPi: 3, category: 'Electronics', condition: 'good', images: ['a', 'b', 'c'] })
  assert.ok(caps.tips.some((t) => t.id === 'title-caps'))
  const strong = coachListing({
    title: 'Sony WH-1000XM4 headphones, black',
    description: 'Used in good condition with light wear on the ear pads. Includes the original case, cable, and box. Works perfectly.',
    priceInPi: 40,
    category: 'Electronics',
    condition: 'good',
    images: ['a', 'b', 'c'],
  })
  assert.equal(strong.score, 100)
  assert.equal(strong.tips.length, 0)
  const unsafe = coachListing({ ...{
    title: 'Sony WH-1000XM4 headphones, black',
    description: 'Good condition, call 876-555-1234 or pay with PayPal instead please, includes case.',
    priceInPi: 40,
    category: 'Electronics',
    condition: 'good',
    images: ['a', 'b', 'c'],
  } })
  assert.ok(unsafe.tips.some((t) => t.id === 'safety-contact'))
  assert.ok(unsafe.tips.some((t) => t.id === 'safety-payment'))
})

test('support tabpanel is not focusable, so Retry is not nested interactive', () => {
  const src = readFileSync(new URL('../../artifacts/pibazaar/src/app/support/page.tsx', import.meta.url), 'utf8')
  assert.equal(/role="tabpanel"[\s\S]{0,120}tabIndex=\{0\}/.test(src), false)
})
