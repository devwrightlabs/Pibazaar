import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const rootRequire = createRequire(new URL('../../package.json', import.meta.url))
const appRequire = createRequire(new URL('../../artifacts/pibazaar/package.json', import.meta.url))

test('ErrorBoundary logs the error and component stack without showing raw details', () => {
  const ts = rootRequire('typescript')
  const React = appRequire('react')
  const { renderToStaticMarkup } = appRequire('react-dom/server')
  const source = readFileSync(new URL('../../artifacts/pibazaar/src/components/ErrorBoundary.tsx', import.meta.url), 'utf8')
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, esModuleInterop: true },
  })
  const logs = []
  const module = { exports: {} }
  vm.runInNewContext(outputText, {
    module,
    exports: module.exports,
    require: appRequire,
    console: { error: (...args) => logs.push(args) },
  })
  const ErrorBoundary = module.exports.default
  const boundary = new ErrorBoundary({ children: React.createElement('div', null, 'Content') })
  const error = new Error('RAW_INTERNAL_BOUNDARY_ERROR')
  const componentStack = '\n    at BrokenFeed\n    at BrowsePage'
  boundary.state = ErrorBoundary.getDerivedStateFromError(error)
  boundary.componentDidCatch(error, { componentStack })

  assert.equal(logs.length, 1)
  assert.equal(logs[0][0], 'ErrorBoundary caught:')
  assert.equal(logs[0][1], error)
  assert.equal(logs[0][2], componentStack)

  const html = renderToStaticMarkup(boundary.render())
  assert.equal(html.includes(error.message), false)
  assert.equal(html.includes('BrokenFeed'), false)
  assert.match(html, /Something went wrong while loading this content/)
})
