import test from 'node:test'
import assert from 'node:assert/strict'
import { getPiInitOptions, isPiSandboxEnvironment, isPiSandboxOrigin } from '../../artifacts/pibazaar/src/lib/pi-sandbox.ts'

const SANDBOX = { version: '2.0', sandbox: true }
const PROD = { version: '2.0' }

test('sandbox via ancestorOrigins -> sandbox init options', () => {
  const env = { location: { hostname: 'pibazaar-j7v.pages.dev', ancestorOrigins: ['https://sandbox.minepi.com'] }, referrer: '' }
  assert.equal(isPiSandboxEnvironment(env), true)
  assert.deepEqual(getPiInitOptions(env), SANDBOX)
})

test('sandbox via nested ancestorOrigins chain -> sandbox init options', () => {
  const env = { location: { hostname: 'pibazaar-j7v.pages.dev', ancestorOrigins: ['https://pibazaar-j7v.pages.dev', 'https://sandbox.minepi.com'] } }
  assert.deepEqual(getPiInitOptions(env), SANDBOX)
})

test('sandbox via document.referrer -> sandbox init options', () => {
  const env = { location: { hostname: 'pibazaar-j7v.pages.dev' }, referrer: 'https://sandbox.minepi.com/app/123' }
  assert.deepEqual(getPiInitOptions(env), SANDBOX)
})

test('sandbox via hostname -> sandbox init options', () => {
  assert.deepEqual(getPiInitOptions({ location: { hostname: 'sandbox.minepi.com' }, referrer: '' }), SANDBOX)
})

test('Pi Browser / production origins -> no sandbox key', () => {
  const cases = [
    { location: { hostname: 'pibazaar-j7v.pages.dev', ancestorOrigins: ['https://app-cdn.minepi.com'] }, referrer: 'https://minepi.com/' },
    { location: { hostname: 'bazaarnet.app' }, referrer: '' },
    { location: { hostname: 'pibazaar-j7v.pages.dev', ancestorOrigins: [] }, referrer: '' },
  ]
  for (const env of cases) {
    const opts = getPiInitOptions(env)
    assert.deepEqual(opts, PROD)
    assert.equal('sandbox' in opts, false)
  }
})

test('spoofed lookalike hosts never enable sandbox', () => {
  const spoofs = [
    'https://sandbox.minepi.com.evil.com/',
    'https://evil-sandbox.minepi.com/',
    'https://sandbox.minepi.com.attacker.com/path',
    'https://evil.com/?next=https://sandbox.minepi.com',
    'https://evil.com/sandbox.minepi.com',
    'not a url sandbox.minepi.com',
    '',
  ]
  for (const s of spoofs) {
    assert.equal(isPiSandboxOrigin(s), false, s)
    const viaAncestor = getPiInitOptions({ location: { hostname: 'pibazaar-j7v.pages.dev', ancestorOrigins: [s] }, referrer: '' })
    assert.deepEqual(viaAncestor, PROD, 'ancestor ' + s)
    assert.equal('sandbox' in viaAncestor, false)
    const viaRef = getPiInitOptions({ location: { hostname: 'pibazaar-j7v.pages.dev' }, referrer: s })
    assert.deepEqual(viaRef, PROD, 'referrer ' + s)
  }
  for (const h of ['sandbox.minepi.com.evil.com', 'xsandbox.minepi.com', 'minepi.com']) {
    const opts = getPiInitOptions({ location: { hostname: h }, referrer: '' })
    assert.deepEqual(opts, PROD, h)
  }
})

test('no window (SSR) -> no sandbox key', () => {
  assert.deepEqual(getPiInitOptions(), PROD)
})
