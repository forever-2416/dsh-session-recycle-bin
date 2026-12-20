import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import vm from 'node:vm'

const source = await readFile(new URL('../lib/client.js', import.meta.url), 'utf8')
const HIDE_STYLE_ID = 'dsh-session-recycle-bin-hide-trashed'

function bootClient(options = {}) {
  let definition
  let items = []
  const styles = new Map()
  const windowListeners = new Map()
  const cleanups = []
  let menuRegistration

  const document = {
    visibilityState: 'visible',
    head: { appendChild(element) { styles.set(element.id, element) } },
    getElementById(id) { return styles.get(id) || null },
    createElement() {
      return {
        attributes: {},
        id: '',
        textContent: '',
        setAttribute(name, value) { this.attributes[name] = value },
        remove() { styles.delete(this.id) },
      }
    },
    addEventListener() {},
    removeEventListener() {},
  }
  const window = {
    __ModuleLoader__: { load(value) { definition = value } },
    addEventListener(name, listener) { windowListeners.set(name, listener) },
    removeEventListener(name) { windowListeners.delete(name) },
  }
  const sandbox = {
    window,
    document,
    console,
    setInterval() { return 1 },
    clearInterval() {},
    async fetch(_url, init) {
      const request = JSON.parse(init.body)
      if (request.action === 'list') {
        return { ok: true, json: async () => ({ ok: true, items, retentionDays: 30, now: Date.now() }) }
      }
      return { ok: true, json: async () => ({ ok: true }) }
    },
  }
  if (options.cssEscape !== false) {
    sandbox.CSS = { escape(value) { return value.replace(/:/g, '\\:') } }
  }
  vm.createContext(sandbox)
  vm.runInContext(source, sandbox)

  const loaded = definition.factory((name) => {
    assert.equal(name, 'react')
    return {}
  })
  loaded.apply({
    locale: { bind: () => (key) => key, register: () => () => {} },
    effect(setup) {
      const cleanup = setup()
      if (typeof cleanup === 'function') cleanups.push(cleanup)
    },
    slots: { register: () => () => {}, inject() {} },
    contextMenus: { register(value) { menuRegistration = value; return () => {} } },
  })

  return {
    style: () => document.getElementById(HIDE_STYLE_ID),
    hiddenCss: () => document.getElementById(HIDE_STYLE_ID)?.textContent || '',
    setItems(next) { items = next },
    async sync() {
      windowListeners.get('focus')?.()
      await new Promise((resolve) => setImmediate(resolve))
    },
    menuRegistration: () => menuRegistration,
    dispose() { for (const cleanup of cleanups.reverse()) cleanup() },
  }
}

test('the client hides recycle-bin sessions even in the show-archived sidebar mode, and reveals them again after restore', async () => {
  const client = bootClient()
  try {
    await client.sync()
    assert.equal(client.hiddenCss(), '')

    client.setItems([{ sessionId: 'session-abc' }])
    await client.sync()
    assert.equal(client.hiddenCss(), '[data-row-key="session\\:session-abc"]{display:none!important}')

    client.setItems([])
    await client.sync()
    assert.equal(client.hiddenCss(), '')
  } finally {
    client.dispose()
  }
  assert.equal(client.style(), null)
})

test('the trashed-session selector escapes quotes and backslashes when CSS.escape is unavailable', async () => {
  const client = bootClient({ cssEscape: false })
  try {
    client.setItems([{ sessionId: 'a"b\\c' }, { title: 'no session id' }])
    await client.sync()
    assert.equal(client.hiddenCss(), '[data-row-key="session:a\\"b\\\\c"]{display:none!important}')
  } finally {
    client.dispose()
  }
})
