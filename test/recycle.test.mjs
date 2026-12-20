import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  RecycleBin,
  RecycleError,
  RETENTION_DAYS,
  RETENTION_MS,
  AUTO_CLEAN_INTERVAL_MS,
} from '../lib/recycle.js'
import { createHandler } from '../lib/index.js'

const effectSymbol = Symbol.for('cordis.effect')
const DAY = 24 * 60 * 60 * 1000

class FakeTable {
  constructor() {
    this.values = new Map()
    this.queue = Promise.resolve()
    this.failNext = false
    this.writeCount = 0
  }
  enqueue(task, delay = 0) {
    const run = this.queue.then(async () => {
      if (delay) await new Promise(resolve => setTimeout(resolve, delay))
      return task()
    })
    this.queue = run.catch(() => {})
    return run
  }
  put(id, value) {
    return this.enqueue(async () => {
      await Promise.resolve()
      this.writeCount++
      this.values.set(id, value)
    })
  }
  delete(id) {
    return this.enqueue(async () => {
      if (this.failNext) {
        this.failNext = false
        throw new Error('simulated cache delete failure')
      }
      const existed = this.values.delete(id)
      this.writeCount++
      return existed
    })
  }
}

class FakeWorkspace {
  constructor(id, sessionIds) {
    this.id = id
    this.sessionIds = [...sessionIds]
  }
  async detachSession(id) {
    this.sessionIds = this.sessionIds.filter(value => value !== id)
  }
}

class FakeRegistry {
  constructor(ids) {
    this.archivedSessionIds = []
    this.pinnedSessionIds = []
    this.workspaces = [new FakeWorkspace('w1', ids)]
    this.failArchive = false
  }
  list() { return this.workspaces }
  get(id) { return this.workspaces.find(w => w.id === id) }
  async archiveSession(id, options) {
    if (this.failArchive) throw new Error('simulated archive failure')
    assert.equal(options.stopActivity, true)
    if (this.archivedSessionIds.includes(id)) return
    this.archivedSessionIds = [...this.archivedSessionIds, id]
    this.pinnedSessionIds = this.pinnedSessionIds.filter(value => value !== id)
  }
  async unarchiveSession(id) {
    this.archivedSessionIds = this.archivedSessionIds.filter(value => value !== id)
  }
  async pinSession(id) {
    if (this.archivedSessionIds.includes(id)) throw new Error('cannot pin archived session')
    if (!this.pinnedSessionIds.includes(id)) this.pinnedSessionIds = [id, ...this.pinnedSessionIds]
  }
  async unpinSession(id) {
    this.pinnedSessionIds = this.pinnedSessionIds.filter(value => value !== id)
  }
}

class FakeTableHolder {
  constructor() {
    this.table = new FakeTable()
  }
  requireTable() { return this.table }
}

/**
 * A deliberately real-shaped runtime: teardown is the labeled Cordis effect
 * in the parent fiber, and session disposal asynchronously re-puts a cache
 * snapshot. This exercises the ordering that matters for real permanent delete.
 */
class FakeRuntime {
  constructor(t, { ids = ['session-a', 'session-b'], persist = true } = {}) {
    this.root = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-recycle-test-'))
    t?.after?.(() => fs.rmSync(this.root, { recursive: true, force: true }))
    this.sessionsRoot = path.join(this.root, 'sessions', '--project--')
    this.indexFile = path.join(this.root, 'storages', 'session-recycle-bin.json')
    this.cache = new FakeTableHolder()
    this.registry = new FakeRegistry(ids)
    this.agents = new Map()
    this.sessions = new Map()
    this.files = new Map()
    this.unloadCalls = []
    this.failUnload = false
    this.persistence = {
      stat: async (id) => {
        if (this.files.has(id)) return { header: { id }, location: { kind: 'jsonl', path: this.files.get(id) } }
        if (this.agents.has(id)) return { header: { id } }
        return undefined
      },
    }
    for (const id of ids) this.addSession(id, { persist })
  }

  addSession(id, { live = false, persist = true, cached = true } = {}) {
    if (persist) {
      const directory = path.join(this.sessionsRoot, id)
      fs.mkdirSync(directory, { recursive: true })
      const logFile = path.join(directory, 'session.v4.jsonl.zstd')
      fs.writeFileSync(logFile, `log:${id}`)
      this.files.set(id, logFile)
    }
    if (cached) this.cache.table.values.set(id, { identity: { sessionId: id }, rows: { title: id } })
    if (live) this.makeLive(id)
  }

  makeLive(id) {
    const agent = { id, ctx: {} }
    const cacheTable = this.cache.table
    const runtime = this
    const wrapper = async () => {
      runtime.unloadCalls.push(id)
      if (runtime.failUnload) throw new Error('simulated teardown failure')
      // SessionStore detaches, then session/disposed starts an async cache
      // snapshot write that can finish after teardown has returned.
      runtime.sessions.delete(id)
      runtime.agents.delete(id)
      void cacheTable.put(id, { identity: { sessionId: id }, rows: { savedAtDispose: true } })
    }
    wrapper[effectSymbol] = { label: `agentLoop.scope(${id})` }
    const evil = async () => { throw new Error('must never dispose an unrelated effect') }
    evil[effectSymbol] = { label: 'agentLoop.scope(session-other)' }
    const owner = { _disposables: [evil, wrapper] }
    const parent = { fiber: owner }
    agent.ctx = { fiber: { parent } }
    this.agents.set(id, agent)
    this.sessions.set(id, { id })
    this.owner = owner
  }

  ctx() {
    const services = {
      workspaceRegistry: this.registry,
      sessionProjectionCache: this.cache,
      sessionPersistence: this.persistence,
      agents: this.agents,
      sessions: this.sessions,
    }
    return {
      ...services,
      get(name) { return services[name] },
    }
  }

  bin(options = {}) {
    return new RecycleBin(this.ctx(), {
      indexFile: this.indexFile,
      logger: { warn() {} },
      ...options,
    })
  }
}

test('retention is 30 days and the maintenance interval is hourly', () => {
  assert.equal(RETENTION_DAYS, 30)
  assert.equal(RETENTION_MS, 30 * DAY)
  assert.equal(AUTO_CLEAN_INTERVAL_MS, 60 * 60 * 1000)
})

test('trashing archives, remembers pinned state, unloads only the target, and persists', async (t) => {
  const rt = new FakeRuntime(t)
  rt.makeLive('session-a')
  rt.makeLive('session-b')
  await rt.registry.pinSession('session-a')
  await rt.registry.pinSession('session-b')
  let clock = 1_700_000_000_000
  const bin = rt.bin({ now: () => clock })

  const result = await bin.trash('session-a', '  My\u0000 title  ')
  assert.equal(result.alreadyTrashed, false)
  assert.deepEqual(result.warnings, [])
  assert.equal(result.item.title, 'My title')
  assert.equal(result.item.wasPinned, true)
  assert.equal(result.item.deletedAt, clock)
  assert.equal(result.item.expiresAt, clock + RETENTION_MS)
  assert.deepEqual(rt.unloadCalls, ['session-a'])
  assert.equal(rt.agents.has('session-a'), false)
  assert.equal(rt.agents.has('session-b'), true)
  assert.deepEqual(rt.registry.archivedSessionIds, ['session-a'])
  assert.deepEqual(rt.registry.pinnedSessionIds, ['session-b'])

  clock += 5000
  const again = await bin.trash('session-a', 'other title')
  assert.equal(again.alreadyTrashed, true)
  assert.equal(again.item.deletedAt, 1_700_000_000_000)
  assert.equal(again.item.title, 'My title')
  assert.deepEqual(rt.unloadCalls, ['session-a'])

  const saved = JSON.parse(fs.readFileSync(rt.indexFile, 'utf8'))
  assert.equal(saved.version, 1)
  assert.equal(saved.items.length, 1)
  assert.equal(saved.items[0].sessionId, 'session-a')
  assert.equal(fs.existsSync(rt.indexFile + '.tmp'), false)

  const list = await bin.list()
  assert.equal(list.retentionDays, 30)
  assert.equal(list.now, clock)
  assert.equal(list.items.length, 1)
  assert.equal(list.items[0].wasPinned, true)

  // A second process reloads the index and sees the same durable record.
  const bin2 = rt.bin({ now: () => clock })
  assert.deepEqual((await bin2.list()).items, list.items)

  await assert.rejects(() => bin.trash('session-missing', 'x'), (error) =>
    error instanceof RecycleError && error.code === 'SESSION_NOT_FOUND' && error.status === 404)
  await assert.rejects(() => bin.trash('../escape', 'x'), (error) =>
    error instanceof RecycleError && error.code === 'INVALID_SESSION_ID')
})

test('restore unarchives, re-pins when appropriate, and removes only that bin record', async (t) => {
  const rt = new FakeRuntime(t)
  await rt.registry.pinSession('session-a')
  const bin = rt.bin()
  await bin.trash('session-a', 'A')
  await bin.trash('session-b', 'B')

  const restored = await bin.restore('session-a')
  assert.equal(restored.item.id, 'session-a')
  assert.deepEqual(rt.registry.archivedSessionIds, ['session-b'])
  assert.deepEqual(rt.registry.pinnedSessionIds, ['session-a'])
  assert.deepEqual((await bin.list()).items.map(x => x.id), ['session-b'])

  await assert.rejects(() => bin.restore('session-a'), (error) =>
    error instanceof RecycleError && error.code === 'NOT_IN_TRASH' && error.status === 404)

  await bin.restore('session-b')
  assert.deepEqual(rt.registry.archivedSessionIds, [])
  assert.deepEqual(rt.registry.pinnedSessionIds, ['session-a'])
  assert.deepEqual((await bin.list()).items, [])
})

test('trash records the archive before unload and a rolled-back index write leaves no ghost', async (t) => {
  const rt = new FakeRuntime(t)
  rt.makeLive('session-a')
  await rt.registry.pinSession('session-a')
  rt.registry.failArchive = true
  const bin = rt.bin()
  await assert.rejects(() => bin.trash('session-a', 'A'), (error) =>
    error instanceof RecycleError && error.code === 'ARCHIVE_FAILED')
  assert.equal(rt.agents.has('session-a'), true)
  assert.equal(fs.existsSync(rt.indexFile), false)
  rt.registry.failArchive = false

  let failOnce = true
  const originalWrite = bin.writeItems.bind(bin)
  bin.writeItems = (items) => {
    if (failOnce) {
      failOnce = false
      throw new RecycleError('INDEX_WRITE_FAILED', 'disk full', 500)
    }
    return originalWrite(items)
  }
  await assert.rejects(() => bin.trash('session-a', 'A'), (error) => error.code === 'INDEX_WRITE_FAILED')
  assert.deepEqual(rt.registry.archivedSessionIds, [])
  assert.deepEqual(rt.registry.pinnedSessionIds, ['session-a'])
  // The rollback also cancels unload, so the agent is still alive.
  assert.equal(rt.agents.has('session-a'), true)
  assert.deepEqual(rt.unloadCalls, [])
})

test('permanent delete unloads first, removes logs/workspace/cache, and beats the detach-flush race', async (t) => {
  const rt = new FakeRuntime(t)
  rt.makeLive('session-a')
  rt.makeLive('session-b')
  await rt.registry.pinSession('session-a')
  const bin = rt.bin()
  await bin.trash('session-a', 'A')
  const logDir = path.dirname(rt.files.get('session-a'))
  // Pretend the cache was re-created while resident; detach now queues a put.
  await rt.cache.table.put('session-a', { rows: { resident: true } })

  const result = await bin.purge('session-a')
  assert.equal(result.purged, true)
  assert.equal(fs.existsSync(logDir), false)
  assert.equal(fs.existsSync(rt.files.get('session-b')), true)
  assert.equal(rt.cache.table.values.has('session-a'), false)
  assert.equal(rt.cache.table.values.has('session-b'), true)
  assert.deepEqual(rt.registry.archivedSessionIds, [])
  assert.deepEqual(rt.registry.pinnedSessionIds, [])
  assert.deepEqual(rt.registry.get('w1').sessionIds, ['session-b'])
  assert.equal(rt.agents.has('session-b'), true)
  assert.deepEqual(rt.unloadCalls, ['session-a'])
  assert.deepEqual((await bin.list()).items, [])
  assert.deepEqual(JSON.parse(fs.readFileSync(rt.indexFile, 'utf8')).items, [])
  await rt.cache.table.queue
  // The detach snapshot put did execute, in order before our delete.
  assert.equal(rt.cache.table.values.has('session-a'), false)
})

test('failed teardown blocks permanent delete completely; the bin record remains', async (t) => {
  const rt = new FakeRuntime(t)
  rt.makeLive('session-a')
  const bin = rt.bin()
  await bin.trash('session-a', 'A')
  rt.makeLive('session-a') // simulate a resumed/archived session being selected
  rt.failUnload = true
  const logDir = path.dirname(rt.files.get('session-a'))
  await assert.rejects(() => bin.purge('session-a'), (error) => error.code === 'SESSION_UNLOAD_FAILED')
  assert.equal(fs.existsSync(logDir), true)
  assert.equal(rt.cache.table.values.has('session-a'), true)
  assert.equal(rt.registry.archivedSessionIds.includes('session-a'), true)
  assert.equal((await bin.list()).items.length, 1)
  rt.failUnload = false
  await bin.purge('session-a')
  assert.equal(fs.existsSync(logDir), false)
  assert.equal((await bin.list()).items.length, 0)
})

test('a failed cache deletion is retryable without losing the entry or touching other sessions', async (t) => {
  const rt = new FakeRuntime(t)
  const bin = rt.bin()
  await bin.trash('session-a', 'A')
  rt.cache.table.failNext = true
  await assert.rejects(() => bin.purge('session-a'), (error) => error.code === 'CACHE_DELETE_FAILED')
  assert.equal(fs.existsSync(path.dirname(rt.files.get('session-a'))), false)
  assert.equal(rt.registry.archivedSessionIds.includes('session-a'), false)
  assert.equal((await bin.list()).items.length, 1)
  assert.equal(rt.cache.table.values.has('session-b'), true)
  await bin.purge('session-a')
  assert.equal((await bin.list()).items.length, 0)
  assert.equal(rt.cache.table.values.has('session-a'), false)
  assert.equal(rt.cache.table.values.has('session-b'), true)
})

test('30-day auto cleanup uses deletion time, survives a restart, and respects serialization', async (t) => {
  const rt = new FakeRuntime(t)
  const start = 1_800_000_000_000
  let clock = start
  const bin = rt.bin({ now: () => clock })
  await bin.trash('session-a', 'A')
  clock = start + 1000
  await bin.trash('session-b', 'B')

  clock = start + RETENTION_MS - 1
  let binAfterRestart = rt.bin({ now: () => clock })
  assert.equal((await binAfterRestart.list()).items.length, 2)

  // Restoring is the only reset: B is kept because it was restored and
  // deleted again later; A is now exactly 30 days old and expires.
  await binAfterRestart.restore('session-b')
  await binAfterRestart.trash('session-b', 'B')
  clock = start + RETENTION_MS
  binAfterRestart = rt.bin({ now: () => clock })
  const listed = await binAfterRestart.list()
  assert.deepEqual(listed.items.map(item => item.id), ['session-b'])
  assert.equal(fs.existsSync(path.dirname(rt.files.get('session-a'))), false)
  assert.equal(fs.existsSync(path.dirname(rt.files.get('session-b'))), true)
  assert.equal(rt.cache.table.values.has('session-a'), false)
  assert.equal(rt.cache.table.values.has('session-b'), true)
  assert.equal(rt.registry.archivedSessionIds.includes('session-a'), false)
  assert.equal(rt.registry.archivedSessionIds.includes('session-b'), true)
})

test('a failed auto purge stays in the bin and a later sweep finishes it', async (t) => {
  const rt = new FakeRuntime(t)
  let clock = 1_900_000_000_000
  const bin = rt.bin({ now: () => clock })
  await bin.trash('session-a', 'A')
  clock += RETENTION_MS
  rt.cache.table.failNext = true
  let sweep = await bin.sweep()
  assert.deepEqual(sweep.removed, [])
  assert.deepEqual(sweep.failed, [{ id: 'session-a', code: 'CACHE_DELETE_FAILED' }])
  assert.equal(bin.items.size, 1)
  assert.equal(JSON.parse(fs.readFileSync(rt.indexFile, 'utf8')).items.length, 1)
  sweep = await bin.sweep()
  assert.deepEqual(sweep.removed, ['session-a'])
  assert.deepEqual(sweep.failed, [])
  assert.equal((await bin.list()).items.length, 0)
})

test('the startup timer is unref-ed, sweeps on start, can be stopped, and a corrupt index is preserved', async (t) => {
  const rt = new FakeRuntime(t)
  let clock = 1_950_000_000_000
  const bin = rt.bin({ now: () => clock })
  await bin.trash('session-a', 'A')
  clock += RETENTION_MS
  const binAtStart = rt.bin({ now: () => clock })
  const stop = binAtStart.startAutoCleanup(60_000)
  await binAtStart.list()
  assert.equal((await binAtStart.list()).items.length, 0)
  stop()

  fs.writeFileSync(rt.indexFile, '{not valid json', 'utf8')
  const recovered = rt.bin({ now: () => clock })
  assert.deepEqual((await recovered.list()).items, [])
  const backups = fs.readdirSync(path.dirname(rt.indexFile)).filter(name => name.includes('.corrupt-'))
  assert.equal(backups.length, 1)
  assert.equal(fs.readFileSync(path.join(path.dirname(rt.indexFile), backups[0]), 'utf8'), '{not valid json')
})

test('HTTP handler exposes only the four actions and returns structured errors', async () => {
  const rt = new FakeRuntime(null)
  const bin = rt.bin()
  const handler = createHandler(bin, { warn() {} })

  async function invoke(method, payload) {
    const chunks = payload === undefined ? [] : [Buffer.from(typeof payload === 'string' ? payload : JSON.stringify(payload))]
    const request = {
      method,
      async *[Symbol.asyncIterator]() { for (const chunk of chunks) yield chunk },
    }
    const headers = {}
    let body = ''
    const response = {
      headersSent: false,
      writableEnded: false,
      setHeader(name, value) { headers[name.toLowerCase()] = value },
      writeHead(status, values) { this.status = status; Object.assign(headers, values) },
      end(value) { body = value; this.writableEnded = true },
    }
    await handler(request, response)
    return { status: response.status, headers, json: JSON.parse(body) }
  }

  assert.equal((await invoke('GET', undefined)).status, 405)
  assert.equal((await invoke('POST', '{oops')).json.error.code, 'INVALID_JSON')
  assert.equal((await invoke('POST', { action: 'drop-database' })).json.error.code, 'UNKNOWN_ACTION')
  assert.equal((await invoke('POST', { action: 'trash', sessionId: 'x', title: 'x'.repeat(70_000) })).status, 413)
  const trashed = await invoke('POST', { action: 'trash', sessionId: 'session-a', title: 'A' })
  assert.equal(trashed.status, 200)
  assert.equal(trashed.headers['content-type'], 'application/json; charset=utf-8')
  assert.equal(trashed.headers['cache-control'], 'no-store')
  assert.equal(trashed.json.ok, true)
  assert.equal((await invoke('POST', { action: 'list' })).json.items.length, 1)
  assert.equal((await invoke('POST', { action: 'restore', id: 'session-a' })).json.ok, true)
  assert.equal((await invoke('POST', { action: 'purge', id: 'session-a' })).json.error.code, 'NOT_IN_TRASH')
  fs.rmSync(rt.root, { recursive: true, force: true })
})
