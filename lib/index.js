import os from 'node:os'
import path from 'node:path'
import { RecycleBin, RecycleError } from './recycle.js'

export const name = 'dsh-session-recycle-bin'
export const ROUTE = '/_dsh-session-recycle-bin/api'

const MAX_BODY_BYTES = 64 * 1024

function dshHome() {
  return process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
}

function sendJson(response, status, payload) {
  if (response.headersSent || response.writableEnded) return
  const body = JSON.stringify(payload)
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(body),
  })
  response.end(body)
}

async function readJson(request) {
  const chunks = []
  let size = 0
  for await (const chunk of request) {
    size += chunk.length
    if (size > MAX_BODY_BYTES) {
      throw new RecycleError('PAYLOAD_TOO_LARGE', 'Request body is too large.', 413)
    }
    chunks.push(chunk)
  }
  if (size === 0) return {}
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('not an object')
    return value
  } catch {
    throw new RecycleError('INVALID_JSON', 'Request body must be a JSON object.', 400)
  }
}

export function createHandler(bin, logger = console) {
  return async function handle(request, response) {
    try {
      if (request.method !== 'POST') {
        response.setHeader?.('allow', 'POST')
        throw new RecycleError('METHOD_NOT_ALLOWED', 'Use POST for this endpoint.', 405)
      }
      const body = await readJson(request)
      const id = body.sessionId ?? body.id
      switch (body.action) {
        case 'list':
          return sendJson(response, 200, { ok: true, ...(await bin.list()) })
        case 'trash':
          return sendJson(response, 200, { ok: true, ...(await bin.trash(id, body.title)) })
        case 'restore':
          return sendJson(response, 200, { ok: true, ...(await bin.restore(id)) })
        case 'purge':
          return sendJson(response, 200, { ok: true, ...(await bin.purge(id)) })
        default:
          throw new RecycleError('UNKNOWN_ACTION', 'Unknown recycle-bin action.', 400)
      }
    } catch (error) {
      if (error instanceof RecycleError) {
        return sendJson(response, error.status ?? 500, {
          ok: false,
          error: { code: error.code, message: error.message },
        })
      }
      try {
        logger?.warn?.(`[dsh-session-recycle-bin] request failed: ${error?.message ?? error}`)
      } catch { /* logging is best effort */ }
      return sendJson(response, 500, {
        ok: false,
        error: { code: 'INTERNAL_ERROR', message: 'The recycle-bin operation failed.' },
      })
    }
  }
}

export function apply(ctx) {
  const indexFile = path.join(dshHome(), 'storages', 'session-recycle-bin.json')
  const bin = new RecycleBin(ctx, { indexFile, logger: console })

  // Startup + hourly sweeps expire entries untouched for 30 days. They share
  // the operation queue, so a sweep can never overtake a restore request.
  ctx.effect(() => bin.startAutoCleanup(), 'sessionRecycleBin.autoCleanup')

  ctx.inject(['webServer'], (child) => {
    child.effect(
      () => child.webServer.register({
        kind: 'exact',
        path: ROUTE,
        handler: createHandler(bin, console),
      }),
      'sessionRecycleBin.httpRoute',
    )
  })
}

export const inject = []
export default { name, apply }
