import fs from 'node:fs'
import path from 'node:path'

/** How long an untouched recycle-bin entry is kept. */
export const RETENTION_DAYS = 30
export const RETENTION_MS = RETENTION_DAYS * 24 * 60 * 60 * 1000
export const INDEX_VERSION = 1
export const AUTO_CLEAN_INTERVAL_MS = 60 * 60 * 1000

const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$/

export class RecycleError extends Error {
  constructor(code, message, status = 500) {
    super(message)
    this.name = 'RecycleError'
    this.code = code
    this.status = status
  }
}

function assertSessionId(id) {
  if (typeof id !== 'string' || !ID_PATTERN.test(id)) {
    throw new RecycleError('INVALID_SESSION_ID', 'Invalid session id.', 400)
  }
}

function cleanTitle(title) {
  if (typeof title !== 'string') return ''
  return title.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 240)
}

function safeNumber(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null
}

/**
 * Durable recycle-bin bookkeeping and the three session operations.
 *
 * The bin is intentionally independent from Harness' own storage primitives:
 * it is one small, atomically-replaced JSON file, and every destructive step
 * is ordered so a retry after a crash can finish the same operation.
 */
export class RecycleBin {
  constructor(ctx, { indexFile, now = () => Date.now(), logger = console, retentionMs = RETENTION_MS } = {}) {
    if (!indexFile) throw new Error('RecycleBin needs an indexFile')
    this.ctx = ctx
    this.indexFile = indexFile
    this.now = now
    this.logger = logger
    this.retentionMs = retentionMs
    this.items = new Map()
    this.loaded = false
    this.queue = Promise.resolve()
  }

  /** @returns {Promise<{items: Array<object>, retentionDays: number, now: number}>} */
  list() {
    return this.enqueue(() => this.listLocked())
  }

  trash(sessionId, title) {
    return this.enqueue(() => this.trashLocked(sessionId, title))
  }

  restore(sessionId) {
    return this.enqueue(() => this.restoreLocked(sessionId))
  }

  purge(sessionId) {
    return this.enqueue(() => this.purgeLocked(sessionId))
  }

  /** Removes expired records. Failed items stay in the bin for the next sweep. */
  sweep() {
    return this.enqueue(() => this.sweepLocked())
  }

  /**
   * Start periodic cleanup. The startup sweep and every periodic sweep use the
   * same serialized queue as user actions, so they cannot race a restore.
   */
  startAutoCleanup(intervalMs = AUTO_CLEAN_INTERVAL_MS) {
    let stopped = false
    const tick = () => {
      if (stopped) return
      void this.sweep().catch(error => this.warn('auto cleanup failed', error))
    }
    const timer = setInterval(tick, intervalMs)
    if (typeof timer.unref === 'function') timer.unref()
    // Load immediately and apply the retention rule on startup as well.
    void this.sweep().catch(error => this.warn('startup cleanup failed', error))
    return () => {
      stopped = true
      clearInterval(timer)
    }
  }

  // ---- serialization + persistence -------------------------------------

  enqueue(task) {
    const run = this.queue.then(task)
    this.queue = run.catch(() => {})
    return run
  }

  warn(message, error) {
    try {
      this.logger?.warn?.(`[dsh-session-recycle-bin] ${message}: ${error?.message ?? error}`)
    } catch {
      // Logging must never break a user operation.
    }
  }

  ensureLoaded() {
    if (this.loaded) return
    this.loaded = true
    let raw
    try {
      raw = fs.readFileSync(this.indexFile, 'utf8')
    } catch (error) {
      if (error?.code === 'ENOENT') return
      throw new RecycleError('INDEX_READ_FAILED', 'Could not read the recycle-bin index.', 500)
    }
    try {
      const parsed = JSON.parse(raw)
      if (!parsed || parsed.version !== INDEX_VERSION || !Array.isArray(parsed.items)) {
        throw new Error('unsupported index shape')
      }
      for (const rawItem of parsed.items) {
        if (!rawItem || typeof rawItem.sessionId !== 'string' || !ID_PATTERN.test(rawItem.sessionId)) continue
        const deletedAt = safeNumber(rawItem.deletedAt)
        if (deletedAt === null) continue
        this.items.set(rawItem.sessionId, {
          sessionId: rawItem.sessionId,
          title: cleanTitle(rawItem.title),
          deletedAt,
          wasPinned: rawItem.wasPinned === true,
        })
      }
    } catch (error) {
      // Never overwrite an unreadable index. Keep it for manual recovery and
      // continue with an empty in-memory bin.
      const backup = `${this.indexFile}.corrupt-${this.now()}`
      try {
        fs.renameSync(this.indexFile, backup)
      } catch {
        // The original still exists; the save path below will refuse to silently lose it.
        throw new RecycleError('INDEX_UNREADABLE', 'The recycle-bin index is unreadable.', 500)
      }
      this.warn(`unreadable index moved to ${path.basename(backup)}`, error)
    }
  }

  writeItems(items) {
    const dir = path.dirname(this.indexFile)
    fs.mkdirSync(dir, { recursive: true })
    const temp = `${this.indexFile}.${process.pid}.${Date.now()}.tmp`
    const payload = JSON.stringify({
      version: INDEX_VERSION,
      updatedAt: this.now(),
      items: [...items.values()],
    }, null, 2) + '\n'
    try {
      fs.writeFileSync(temp, payload, { encoding: 'utf8', mode: 0o600 })
      fs.renameSync(temp, this.indexFile)
    } catch (error) {
      try { fs.rmSync(temp, { force: true }) } catch { /* best-effort temporary cleanup */ }
      throw new RecycleError('INDEX_WRITE_FAILED', 'Could not save the recycle-bin index.', 500)
    }
    this.items = items
  }

  cloneItems() {
    return new Map([...this.items].map(([id, record]) => [id, { ...record }]))
  }

  view(record) {
    return {
      id: record.sessionId,
      sessionId: record.sessionId,
      title: record.title,
      deletedAt: record.deletedAt,
      expiresAt: record.deletedAt + this.retentionMs,
      wasPinned: record.wasPinned,
    }
  }

  // ---- locked operations (run only through enqueue) ---------------------

  async listLocked() {
    this.ensureLoaded()
    await this.sweepLocked()
    const items = [...this.items.values()]
      .sort((a, b) => b.deletedAt - a.deletedAt)
      .map(record => this.view(record))
    return { items, retentionDays: RETENTION_DAYS, now: this.now() }
  }

  async sweepLocked() {
    this.ensureLoaded()
    const expired = [...this.items.values()]
      .filter(record => this.now() - record.deletedAt >= this.retentionMs)
      .sort((a, b) => a.deletedAt - b.deletedAt)
    const removed = []
    const failed = []
    for (const record of expired) {
      try {
        await this.purgeLocked(record.sessionId)
        removed.push(record.sessionId)
      } catch (error) {
        failed.push({ id: record.sessionId, code: error?.code ?? 'PURGE_FAILED' })
        this.warn(`could not auto-delete ${record.sessionId}`, error)
      }
    }
    return { removed, failed }
  }

  async sessionExists(sessionId) {
    if (this.ctx.get('agents')?.get?.(sessionId)) return true
    try {
      return !!(await this.ctx.get('sessionPersistence')?.stat?.(sessionId))
    } catch {
      return false
    }
  }

  async trashLocked(sessionId, title) {
    this.ensureLoaded()
    assertSessionId(sessionId)
    const existing = this.items.get(sessionId)
    if (existing) return { item: this.view(existing), alreadyTrashed: true, warnings: [] }

    const registry = this.ctx.get('workspaceRegistry')
    if (!registry || typeof registry.archiveSession !== 'function') {
      throw new RecycleError('SERVICE_UNAVAILABLE', 'Workspace service is unavailable.', 503)
    }
    if (!(await this.sessionExists(sessionId))) {
      throw new RecycleError('SESSION_NOT_FOUND', 'This session no longer exists.', 404)
    }

    const wasPinned = Array.isArray(registry.pinnedSessionIds) && registry.pinnedSessionIds.includes(sessionId)
    const wasArchived = Array.isArray(registry.archivedSessionIds) && registry.archivedSessionIds.includes(sessionId)
    try {
      await registry.archiveSession(sessionId, { stopActivity: true })
    } catch (error) {
      throw new RecycleError('ARCHIVE_FAILED', error?.message || 'Could not archive this session.', 500)
    }

    const record = {
      sessionId,
      title: cleanTitle(title),
      deletedAt: this.now(),
      wasPinned,
    }
    const next = this.cloneItems()
    next.set(sessionId, record)
    try {
      this.writeItems(next)
    } catch (error) {
      // Do not leave an archived session with no bin record. Best-effort undo.
      if (!wasArchived) {
        try { await registry.unarchiveSession(sessionId) } catch (rollbackError) { this.warn('archive rollback failed', rollbackError) }
      }
      if (wasPinned) {
        try { await registry.pinSession(sessionId) } catch (rollbackError) { this.warn('pin rollback failed', rollbackError) }
      }
      throw error
    }

    const warnings = []
    try {
      await this.unloadLive(sessionId)
    } catch (error) {
      // The archive is durable and the record is saved. A still-resident agent
      // is not allowed to make the menu action lose the bin entry.
      warnings.push('SESSION_UNLOAD_INCOMPLETE')
      this.warn(`session ${sessionId} was archived but could not be unloaded`, error)
    }
    return { item: this.view(record), alreadyTrashed: false, warnings }
  }

  async restoreLocked(sessionId) {
    this.ensureLoaded()
    assertSessionId(sessionId)
    const record = this.items.get(sessionId)
    if (!record) throw new RecycleError('NOT_IN_TRASH', 'This session is not in the recycle bin.', 404)
    const registry = this.ctx.get('workspaceRegistry')
    if (!registry || typeof registry.unarchiveSession !== 'function') {
      throw new RecycleError('SERVICE_UNAVAILABLE', 'Workspace service is unavailable.', 503)
    }

    const wasArchived = Array.isArray(registry.archivedSessionIds) && registry.archivedSessionIds.includes(sessionId)
    try {
      await registry.unarchiveSession(sessionId)
    } catch (error) {
      throw new RecycleError('RESTORE_FAILED', error?.message || 'Could not restore this session.', 500)
    }

    if (record.wasPinned) {
      try {
        if (!registry.pinnedSessionIds?.includes(sessionId)) await registry.pinSession(sessionId)
      } catch (error) {
        this.warn(`session ${sessionId} was restored but not re-pinned`, error)
      }
    }

    const next = this.cloneItems()
    next.delete(sessionId)
    try {
      this.writeItems(next)
    } catch (error) {
      // The record is still safely stored on disk; keep the visible state
      // consistent with it by returning the session to the archive.
      if (wasArchived) {
        try { await registry.archiveSession(sessionId) } catch (rollbackError) { this.warn('restore rollback failed', rollbackError) }
      }
      if (record.wasPinned) {
        try { await registry.unpinSession(sessionId) } catch (rollbackError) { this.warn('pin rollback failed', rollbackError) }
      }
      throw error
    }
    return { item: this.view(record) }
  }

  async purgeLocked(sessionId) {
    this.ensureLoaded()
    assertSessionId(sessionId)
    const record = this.items.get(sessionId)
    if (!record) throw new RecycleError('NOT_IN_TRASH', 'This session is not in the recycle bin.', 404)
    const registry = this.ctx.get('workspaceRegistry')
    if (!registry) throw new RecycleError('SERVICE_UNAVAILABLE', 'Workspace service is unavailable.', 503)

    // 1. Wait for the target's complete teardown (and its final log flush).
    //    If teardown fails, stop before deleting anything.
    await this.unloadLive(sessionId)

    // 2. Delete the session's own log directory. JSONL stores one generation
    //    tree per session; never remove the parent project directory.
    const persistence = this.ctx.get('sessionPersistence')
    if (typeof persistence?.stat === 'function') {
      const snapshot = await persistence.stat(sessionId)
      const location = snapshot?.location
      if (location?.kind === 'jsonl' && typeof location.path === 'string') {
        const directory = path.resolve(path.dirname(location.path))
        if (path.basename(directory) !== sessionId) {
          throw new RecycleError('UNSAFE_SESSION_PATH', 'The session log path failed its safety check.', 500)
        }
        try {
          fs.rmSync(directory, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 })
        } catch (error) {
          throw new RecycleError('LOG_DELETE_FAILED', error?.message || 'Could not remove the session log.', 500)
        }
      }
    }

    // 3. Remove workspace membership and archive/pin flags before forgetting
    //    the session. Index deletion is last so interruption leaves a retry.
    await this.cleanRegistry(sessionId)

    // Unarchive must not resurrect an active agent. If something resumed the
    // session during the registry events, wait for it to stop again.
    await this.unloadLive(sessionId)

    // 4. Queue deletion of the projection cache behind the async detach flush.
    await new Promise(resolve => setImmediate(resolve))
    const cache = this.ctx.get('sessionProjectionCache')
    if (cache) {
      let table
      try {
        table = typeof cache.requireTable === 'function' ? cache.requireTable() : cache.table
      } catch (error) {
        throw new RecycleError('CACHE_DELETE_FAILED', error?.message || 'Could not open the projection cache.', 500)
      }
      if (!table || typeof table.delete !== 'function') {
        throw new RecycleError('CACHE_DELETE_FAILED', 'The projection cache does not support deletion.', 500)
      }
      try {
        await table.delete(sessionId)
      } catch (error) {
        throw new RecycleError('CACHE_DELETE_FAILED', error?.message || 'Could not remove the session cache.', 500)
      }
    }

    // 5. Commit the removal from the bin last.
    const next = this.cloneItems()
    next.delete(sessionId)
    try {
      this.writeItems(next)
    } catch (error) {
      this.warn(`session ${sessionId} was cleaned but its bin record could not be removed`, error)
      throw error
    }
    return { item: this.view(record), purged: true }
  }

  async cleanRegistry(sessionId) {
    const registry = this.ctx.get('workspaceRegistry')
    for (const workspace of Array.isArray(registry.list?.()) ? registry.list() : []) {
      if (!Array.isArray(workspace.sessionIds) || !workspace.sessionIds.includes(sessionId)) continue
      if (typeof workspace.detachSession !== 'function') {
        throw new RecycleError('WORKSPACE_CLEANUP_FAILED', 'Workspace membership could not be cleared.', 500)
      }
      try {
        await workspace.detachSession(sessionId)
      } catch (error) {
        throw new RecycleError('WORKSPACE_CLEANUP_FAILED', error?.message || 'Could not detach the session from its workspace.', 500)
      }
    }
    if (!Array.isArray(registry.pinnedSessionIds) || registry.pinnedSessionIds.includes(sessionId)) {
      if (typeof registry.unpinSession === 'function' && Array.isArray(registry.pinnedSessionIds)) {
        try { await registry.unpinSession(sessionId) } catch (error) { this.warn('could not unpin deleted session', error) }
      }
    }
    if (Array.isArray(registry.archivedSessionIds) && registry.archivedSessionIds.includes(sessionId)) {
      try {
        await registry.unarchiveSession(sessionId)
      } catch (error) {
        throw new RecycleError('WORKSPACE_CLEANUP_FAILED', error?.message || 'Could not clear the session archive flag.', 500)
      }
    }
  }

  /**
   * Invoke the exact Cordis effect that owns an agent's lifecycle. This asks
   * Harness' normal teardown path to cancel activity, close persisted data,
   * and detach the agent/session from their registries.
   */
  async unloadLive(sessionId) {
    const agent = this.ctx.get('agents')?.get?.(sessionId)
    if (!agent) return false
    const scopeFiber = agent.ctx?.fiber
    const ownerFiber = scopeFiber?.parent?.fiber
    const label = `agentLoop.scope(${sessionId})`
    const disposables = ownerFiber?._disposables
    if (!disposables) {
      throw new RecycleError('SESSION_UNLOAD_UNAVAILABLE', 'The session runtime could not be unloaded.', 500)
    }
    let teardown
    for (const candidate of disposables) {
      const meta = candidate?.[Symbol.for('cordis.effect')]
      if (meta?.label === label) {
        teardown = candidate
        break
      }
    }
    if (typeof teardown !== 'function') {
      throw new RecycleError('SESSION_UNLOAD_UNAVAILABLE', 'The session teardown handle was not found.', 500)
    }
    try {
      await teardown()
    } catch (error) {
      throw new RecycleError('SESSION_UNLOAD_FAILED', error?.message || 'The session runtime could not be unloaded.', 500)
    }
    if (this.ctx.get('agents')?.get?.(sessionId)) {
      throw new RecycleError('SESSION_STILL_ACTIVE', 'The session runtime is still active.', 409)
    }
    return true
  }
}
