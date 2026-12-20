import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'

const source = fs.readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')
const returnLine = "      return { inject: ['slots', 'locale', 'contextMenus', 'workspaces', 'sessions'], apply: apply }"

function loadClient() {
  let definition
  const sandbox = {
    window: { __ModuleLoader__: { load(value) { definition = value } } },
    console,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
  }
  const instrumented = source.replace(
    returnLine,
    "      globalThis.__srbTest = { createStore: createStore, trashedRowCss: trashedRowCss };\n" + returnLine,
  )
  assert.notEqual(instrumented, source, 'test instrumentation must find the plugin return line')
  vm.runInNewContext(instrumented, sandbox, { filename: 'client.js' })
  assert.ok(definition)
  const plugin = definition.factory(name => {
    assert.equal(name, 'react')
    return {}
  })
  return { plugin, sandbox }
}

function item(sessionId, title = sessionId) {
  return { sessionId, title, deletedAt: 100, expiresAt: 200 }
}

function fakeRpc(sandbox, responses) {
  const actions = []
  sandbox.fetch = async (url, init) => {
    assert.equal(url, '/_dsh-session-recycle-bin/api')
    assert.equal(init.method, 'POST')
    const action = JSON.parse(init.body).action
    actions.push(action)
    const next = responses.shift()
    assert.ok(next, 'unexpected RPC: ' + action)
    if (next instanceof Error) throw next
    return { ok: true, status: 200, json: async () => next }
  }
  return actions
}

function deferred() {
  let resolve
  let reject
  const promise = new Promise((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

async function waitFor(check, message) {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    if (check()) return
    await new Promise(resolve => setTimeout(resolve, 2))
  }
  assert.fail(message || 'condition was not reached in time')
}

test('client plugin injects the official workspace and session services for reconciliation', () => {
  const { plugin } = loadClient()
  assert.deepEqual(Array.from(plugin.inject), ['slots', 'locale', 'contextMenus', 'workspaces', 'sessions'])
  assert.equal(typeof plugin.apply, 'function')
})

test('purge reconciles both official models and restore reveals the row only after sync', async () => {
  const { sandbox } = loadClient()
  const a = item('session-a')
  const actions = fakeRpc(sandbox, [
    { ok: true, items: [], retentionDays: 30, now: 10 },
    { ok: true, items: [a], retentionDays: 30, now: 11 },
    { ok: true },
    { ok: true, items: [], retentionDays: 30, now: 12 },
    { ok: true },
    { ok: true, items: [], retentionDays: 30, now: 13 },
  ])
  const reconciled = []
  let sessionRefreshes = 0
  let failRefresh = true
  const store = sandbox.__srbTest.createStore(async sessionId => { reconciled.push(sessionId) }, async () => {
    sessionRefreshes += 1
    if (failRefresh) {
      failRefresh = false
      throw new Error('temporary session RPC failure')
    }
  })

  await store.refresh({ quiet: true })
  assert.equal(sessionRefreshes, 1)
  await store.refresh({ quiet: true })
  assert.equal(sessionRefreshes, 2)
  assert.equal(store.getState().items.length, 1)
  assert.deepEqual(Array.from(store.getState().hiddenIds), ['session-a'])
  assert.deepEqual(reconciled, [])

  await store.mutate('purge', { sessionId: a.sessionId })
  assert.deepEqual(Array.from(reconciled), ['session-a'])
  assert.equal(store.getState().items.length, 0)
  assert.deepEqual(Array.from(store.getState().hiddenIds), [])
  assert.equal(sessionRefreshes, 3)

  await store.mutate('restore', { sessionId: a.sessionId })
  assert.deepEqual(Array.from(reconciled), ['session-a'])
  assert.equal(store.getState().items.length, 0)
  assert.deepEqual(Array.from(store.getState().hiddenIds), [])
  assert.equal(sessionRefreshes, 4)
  assert.deepEqual(actions, ['list', 'list', 'purge', 'list', 'restore', 'list'])
})

test('a purged row stays hidden through workspace and session-list reconciliation', async () => {
  const { sandbox } = loadClient()
  const a = item('session-a')
  const b = item('session-b')
  fakeRpc(sandbox, [
    { ok: true, items: [a, b], retentionDays: 30, now: 10 },
    { ok: true },
    { ok: true, items: [b], retentionDays: 30, now: 11 },
  ])
  const reconcileGate = deferred()
  const sessionsGate = deferred()
  const reconciled = []
  let sessionRefreshes = 0
  const store = sandbox.__srbTest.createStore(async sessionId => {
    reconciled.push(sessionId)
    await reconcileGate.promise
  }, async () => {
    sessionRefreshes += 1
    if (sessionRefreshes > 1) await sessionsGate.promise
  })

  await store.refresh({ quiet: true })
  assert.deepEqual(Array.from(store.getState().hiddenIds).sort(), ['session-a', 'session-b'])
  const pending = store.mutate('purge', { sessionId: a.sessionId })
  await waitFor(() => reconciled.length === 1, 'workspace reconciliation did not start')

  // The item has left the settings list, but its sidebar row must stay hidden.
  assert.deepEqual(store.getState().items.map(value => value.sessionId), ['session-b'])
  assert.ok(store.getState().hiddenIds.includes('session-a'))
  await new Promise(resolve => setTimeout(resolve, 80))
  assert.ok(store.getState().hiddenIds.includes('session-a'))

  reconcileGate.resolve()
  await waitFor(() => sessionRefreshes === 2, 'session-list refresh did not start')
  await new Promise(resolve => setTimeout(resolve, 80))
  assert.ok(store.getState().hiddenIds.includes('session-a'))

  sessionsGate.resolve()
  await pending
  assert.deepEqual(Array.from(store.getState().hiddenIds), ['session-b'])
  assert.deepEqual(Array.from(reconciled), ['session-a'])
  assert.equal(sessionRefreshes, 2)
})

test('a failed session-list refresh keeps a purged row hidden until a later retry succeeds', async () => {
  const { sandbox } = loadClient()
  const a = item('session-a')
  fakeRpc(sandbox, [
    { ok: true, items: [a], retentionDays: 30, now: 10 },
    { ok: true },
    { ok: true, items: [], retentionDays: 30, now: 11 },
    { ok: true, items: [], retentionDays: 30, now: 12 },
  ])
  const reconciled = []
  let sessionRefreshes = 0
  const store = sandbox.__srbTest.createStore(async sessionId => {
    reconciled.push(sessionId)
  }, async () => {
    sessionRefreshes += 1
    if (sessionRefreshes === 2) throw new Error('temporary session RPC failure')
  })

  await store.refresh({ quiet: true })
  await store.mutate('purge', { sessionId: a.sessionId })
  assert.equal(store.getState().error, null)
  assert.deepEqual(store.getState().items, [])
  assert.deepEqual(Array.from(store.getState().hiddenIds), ['session-a'])
  assert.deepEqual(Array.from(reconciled), ['session-a'])
  assert.equal(sessionRefreshes, 2)

  await store.refresh({ quiet: true })
  assert.deepEqual(Array.from(store.getState().hiddenIds), [])
  assert.deepEqual(Array.from(reconciled), ['session-a'])
  assert.equal(sessionRefreshes, 3)
})

test('a restored row stays hidden until workspace and session-list sync completes', async () => {
  const { sandbox } = loadClient()
  const a = item('session-a')
  fakeRpc(sandbox, [
    { ok: true, items: [a], retentionDays: 30, now: 10 },
    { ok: true },
    { ok: true, items: [], retentionDays: 30, now: 11 },
  ])
  const reconcileGate = deferred()
  const sessionsGate = deferred()
  let sessionRefreshes = 0
  let reconcileStartups = 0
  const store = sandbox.__srbTest.createStore(async () => {
    reconcileStartups += 1
    await reconcileGate.promise
  }, async () => {
    sessionRefreshes += 1
    if (sessionRefreshes > 1) await sessionsGate.promise
  })

  await store.refresh({ quiet: true })
  const pending = store.mutate('restore', { sessionId: a.sessionId })
  await waitFor(() => reconcileStartups === 1, 'workspace reconciliation did not start')
  assert.deepEqual(store.getState().items, [])
  assert.deepEqual(Array.from(store.getState().hiddenIds), ['session-a'])

  reconcileGate.resolve()
  await waitFor(() => sessionRefreshes === 2, 'session-list refresh did not start')
  assert.ok(store.getState().hiddenIds.includes('session-a'))
  sessionsGate.resolve()
  await pending
  assert.deepEqual(Array.from(store.getState().hiddenIds), [])
  assert.equal(sessionRefreshes, 2)
})

test('session-list refresh is retried when it fails and does not replace a successful bin load', async () => {
  const { sandbox } = loadClient()
  fakeRpc(sandbox, [
    { ok: true, items: [], retentionDays: 30, now: 10 },
    { ok: true, items: [], retentionDays: 30, now: 11 },
  ])
  let attempts = 0
  const store = sandbox.__srbTest.createStore(null, async () => {
    attempts += 1
    if (attempts === 1) throw new Error('temporary session RPC failure')
  })
  await store.refresh({ quiet: true })
  assert.equal(store.getState().error, null)
  assert.equal(store.getState().loaded, true)
  assert.equal(attempts, 1)
  await store.refresh({ quiet: true })
  assert.equal(attempts, 2)
})

test('any disappeared bin entry reconciles, including automatic expiry, and failures retry', async () => {
  const { sandbox } = loadClient()
  const a = item('session-a')
  const b = item('session-b')
  const c = item('session-c')
  fakeRpc(sandbox, [
    { ok: true, items: [], retentionDays: 30, now: 10 },
    { ok: true, items: [a, b], retentionDays: 30, now: 11 },
    { ok: true, items: [b], retentionDays: 30, now: 12 },
    { ok: true, items: [b], retentionDays: 30, now: 13 },
    { ok: true, items: [b, c], retentionDays: 30, now: 14 },
    { ok: true, items: [b], retentionDays: 30, now: 15 },
    { ok: true, items: [b], retentionDays: 30, now: 16 },
  ])
  const reconciled = []
  let failA = true
  const store = sandbox.__srbTest.createStore(async sessionId => {
    reconciled.push(sessionId)
    if (sessionId === 'session-a' && failA) {
      failA = false
      throw new Error('temporary workspace RPC failure')
    }
  })

  await store.refresh({ quiet: true })
  await store.refresh({ quiet: true })
  // A vanished without a mutate() call (for example, automatic expiry).
  await store.refresh({ quiet: true })
  assert.deepEqual(Array.from(reconciled), ['session-a'])
  assert.equal(store.getState().items.length, 1)
  assert.deepEqual(Array.from(store.getState().hiddenIds).sort(), ['session-a', 'session-b'])
  assert.equal(store.getState().error, null)

  // A failed reconciliation does not turn a successful list into an error and retries later.
  await store.refresh({ quiet: true })
  assert.deepEqual(Array.from(reconciled), ['session-a', 'session-a'])
  assert.deepEqual(Array.from(store.getState().hiddenIds), ['session-b'])

  // Newly added entries are never unarchived; only the one that vanished is.
  await store.refresh({ quiet: true })
  assert.deepEqual(Array.from(reconciled), ['session-a', 'session-a'])
  await store.refresh({ quiet: true })
  assert.deepEqual(Array.from(reconciled), ['session-a', 'session-a', 'session-c'])
  await store.refresh({ quiet: true })
  assert.deepEqual(Array.from(reconciled), ['session-a', 'session-a', 'session-c'])
  assert.deepEqual(Array.from(store.getState().hiddenIds), ['session-b'])
})
