import test from 'node:test'
import assert from 'node:assert/strict'
import { formatPi, formatPiAmount } from '../../artifacts/pibazaar/src/lib/formatPi.ts'

test('formatPi trims trailing zeros and keeps up to 4 decimals', () => {
  assert.equal(formatPi('1.0000'), '1')
  assert.equal(formatPi('5.0000'), '5')
  assert.equal(formatPi('0.5000'), '0.5')
  assert.equal(formatPi('12.5000'), '12.5')
  assert.equal(formatPi('0.1234'), '0.1234')
  assert.equal(formatPi(1), '1')
  assert.equal(formatPi(0.1 + 0.2), '0.3')
  assert.equal(formatPi(null), '0')
  assert.equal(formatPi('abc'), '0')
  assert.equal(formatPiAmount('1.0000'), '1 Pi')
  assert.equal(formatPiAmount('0.5000'), '0.5 Pi')
})
