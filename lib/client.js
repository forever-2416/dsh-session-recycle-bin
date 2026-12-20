(function () {
  var loader = window.__ModuleLoader__
  if (!loader || typeof loader.load !== 'function') return

  loader.load({
    id: 'dsh-session-recycle-bin',
    factory: function (require) {
      var React = require('react')
      var h = React.createElement
      var NS = 'dsh-session-recycle-bin'
      var ROUTE = '/_dsh-session-recycle-bin/api'
      var SETTINGS_ID = 'session-recycle-bin'
      var MENU_ID = 'dsh-session-recycle-bin.delete'
      var ICON_KEY = 'dsh-session-recycle-bin.trash'
      var STYLE_ID = 'dsh-session-recycle-bin-styles'
      var HIDE_STYLE_ID = 'dsh-session-recycle-bin-hide-trashed'
      var DAY_MS = 24 * 60 * 60 * 1000

      var translate = function (key) { return key }
      var binStore = null

      var MESSAGES = {
        zh: {
          'date.locale': 'zh-CN',
          'settings.title': '回收站',
          'settings.subtitle': '已删除的会话会暂存在这里，你可以恢复或彻底删除。',
          'menu.delete': '删除会话',
          'menu.fail': '删除会话失败，请稍后重试',
          'item.untitled': '未命名会话',
          'item.deletedOn': '删除于',
          'item.remaining': '还剩 {n} 天',
          'item.remainingOne': '还剩 1 天',
          'item.expiring': '即将自动删除',
          'action.restore': '恢复',
          'action.restoring': '正在恢复…',
          'action.purge': '彻底删除',
          'action.purging': '正在删除…',
          'action.cancel': '取消',
          'action.retry': '重试',
          'empty.title': '回收站是空的',
          'empty.description': '在会话菜单里点击「删除会话」，删掉的会话就会出现在这里。',
          'loading.label': '正在加载回收站',
          'error.title': '无法加载回收站',
          'notice.restored': '会话已恢复到会话列表。',
          'notice.purged': '会话已彻底删除。',
          'confirm.title': '彻底删除这个会话？',
          'confirm.description': '删除后将无法恢复，会话记录会被永久移除。',
          'confirm.note': '此操作不可撤销。',
          'footer.retention': '回收站中的会话三十天内未操作，将自动彻底删除。',
          'error.default': '操作失败，请稍后重试。',
          'error.NETWORK_ERROR': '无法连接到 DeepSeek Harness，请检查应用是否仍在运行。',
          'error.BAD_RESPONSE': '服务返回了无法识别的内容，请稍后重试。',
          'error.SERVICE_UNAVAILABLE': '所需服务暂时不可用，请稍后重试。',
          'error.SESSION_NOT_FOUND': '这个会话已经不存在了。',
          'error.NOT_IN_TRASH': '这个会话不在回收站里，可能已恢复或已删除。',
          'error.ARCHIVE_FAILED': '删除会话失败，请稍后重试。',
          'error.RESTORE_FAILED': '恢复会话失败，请稍后重试。',
          'error.INDEX_WRITE_FAILED': '回收站记录保存失败，请检查磁盘空间后重试。',
          'error.INDEX_READ_FAILED': '无法读取回收站记录，请稍后重试。',
          'error.INDEX_UNREADABLE': '回收站记录已损坏，无法读取。',
          'error.SESSION_UNLOAD_UNAVAILABLE': '会话仍在使用中，暂时无法彻底删除，请稍后重试。',
          'error.SESSION_UNLOAD_FAILED': '会话仍在使用中，暂时无法彻底删除，请稍后重试。',
          'error.SESSION_STILL_ACTIVE': '会话仍在使用中，暂时无法彻底删除，请稍后重试。',
          'error.CACHE_DELETE_FAILED': '彻底删除没有完成，回收站记录已保留，请稍后重试。',
          'error.LOG_DELETE_FAILED': '彻底删除没有完成，回收站记录已保留，请稍后重试。',
          'error.WORKSPACE_CLEANUP_FAILED': '彻底删除没有完成，回收站记录已保留，请稍后重试。',
          'error.UNSAFE_SESSION_PATH': '会话文件的路径校验未通过，已停止删除。',
          'error.INTERNAL_ERROR': '操作失败，请稍后重试。',
        },
        en: {
          'date.locale': 'en-US',
          'settings.title': 'Recycle Bin',
          'settings.subtitle': 'Deleted sessions stay here until you restore or permanently delete them.',
          'menu.delete': 'Delete session',
          'menu.fail': 'Could not delete the session. Please try again.',
          'item.untitled': 'Untitled session',
          'item.deletedOn': 'Deleted',
          'item.remaining': '{n} days left',
          'item.remainingOne': '1 day left',
          'item.expiring': 'Auto-delete soon',
          'action.restore': 'Restore',
          'action.restoring': 'Restoring…',
          'action.purge': 'Delete permanently',
          'action.purging': 'Deleting…',
          'action.cancel': 'Cancel',
          'action.retry': 'Retry',
          'empty.title': 'Recycle Bin is empty',
          'empty.description': 'Choose “Delete session” from a session’s menu and it will appear here.',
          'loading.label': 'Loading recycle bin',
          'error.title': 'Could not load the recycle bin',
          'notice.restored': 'Session restored to your session list.',
          'notice.purged': 'Session permanently deleted.',
          'confirm.title': 'Permanently delete this session?',
          'confirm.description': 'It cannot be undone. The session and its history will be removed for good.',
          'confirm.note': 'This action cannot be undone.',
          'footer.retention': 'Sessions left untouched in the recycle bin for 30 days are permanently deleted automatically.',
          'error.default': 'The operation failed. Please try again.',
          'error.NETWORK_ERROR': 'Could not reach DeepSeek Harness. Check that the app is still running.',
          'error.BAD_RESPONSE': 'The service returned an unexpected response. Please try again.',
          'error.SERVICE_UNAVAILABLE': 'A required service is temporarily unavailable. Please try again.',
          'error.SESSION_NOT_FOUND': 'This session no longer exists.',
          'error.NOT_IN_TRASH': 'This session is not in the recycle bin. It may already have been restored or deleted.',
          'error.ARCHIVE_FAILED': 'Could not delete the session. Please try again.',
          'error.RESTORE_FAILED': 'Could not restore the session. Please try again.',
          'error.INDEX_WRITE_FAILED': 'Could not save the recycle-bin index. Check available disk space and try again.',
          'error.INDEX_READ_FAILED': 'Could not read the recycle-bin index. Please try again.',
          'error.INDEX_UNREADABLE': 'The recycle-bin index is unreadable.',
          'error.SESSION_UNLOAD_UNAVAILABLE': 'The session is still in use and cannot be permanently deleted yet. Please try again.',
          'error.SESSION_UNLOAD_FAILED': 'The session is still in use and cannot be permanently deleted yet. Please try again.',
          'error.SESSION_STILL_ACTIVE': 'The session is still in use and cannot be permanently deleted yet. Please try again.',
          'error.CACHE_DELETE_FAILED': 'Permanent deletion did not finish. The recycle-bin entry was kept; please try again.',
          'error.LOG_DELETE_FAILED': 'Permanent deletion did not finish. The recycle-bin entry was kept; please try again.',
          'error.WORKSPACE_CLEANUP_FAILED': 'Permanent deletion did not finish. The recycle-bin entry was kept; please try again.',
          'error.UNSAFE_SESSION_PATH': 'The session path failed its safety check, so deletion was stopped.',
          'error.INTERNAL_ERROR': 'The operation failed. Please try again.',
        },
      }

      var STYLESHEET = [
        '.srb-page{box-sizing:border-box;display:flex;flex-direction:column;min-height:100%;padding:8px 0 0;color:var(--dsw-alias-label-primary);font-size:13px;line-height:20px;-webkit-font-smoothing:antialiased}',
        '.srb-page *{box-sizing:border-box}',
        '.srb-header{display:flex;align-items:flex-start;justify-content:space-between;gap:16px;margin-bottom:16px}',
        '.srb-title{margin:0;color:var(--dsw-alias-label-primary);font-size:18px;font-weight:500;line-height:28px}',
        '.srb-subtitle{margin:4px 0 0;color:var(--dsw-alias-label-secondary);font-size:13px;line-height:20px}',
        '.srb-main{display:flex;flex:1;flex-direction:column;min-height:0}',
        '.srb-card{overflow:hidden;border:.5px solid var(--dsw-alias-settings-card-stroke,var(--dsw-alias-border-l2));border-radius:var(--dsw-radius-xl,20px);background:var(--dsw-alias-settings-card-fill,var(--dsw-alias-bg-layer-2))}',
        '.srb-row{display:flex;align-items:center;gap:12px;min-height:66px;padding:13px 16px}',
        '.srb-row+.srb-row{border-top:.5px solid var(--dsw-alias-border-l2)}',
        '.srb-item-icon{display:flex;flex:none;align-items:center;justify-content:center;width:38px;height:38px;border-radius:var(--dsw-radius-md,12px);color:var(--dsw-alias-state-error-primary);background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 9%,transparent)}',
        '.srb-row-body{flex:1;min-width:0}',
        '.srb-row-title{overflow:hidden;color:var(--dsw-alias-label-primary);font-size:14px;font-weight:500;line-height:22px;text-overflow:ellipsis;white-space:nowrap}',
        '.srb-row-meta{margin-top:1px;overflow:hidden;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:18px;text-overflow:ellipsis;white-space:nowrap}',
        '.srb-row-actions{display:flex;flex:none;align-items:center;gap:6px}',
        '.srb-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;height:32px;padding:0 12px;border:0;border-radius:var(--dsw-radius-sm,8px);font-family:inherit;font-size:13px;font-weight:500;line-height:20px;white-space:nowrap;cursor:pointer;user-select:none;transition:background-color .15s ease,color .15s ease,opacity .15s ease;-webkit-tap-highlight-color:transparent}',
        '.srb-btn:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}',
        '.srb-btn:disabled{cursor:not-allowed;opacity:.52}',
        '.srb-btn-md{height:36px;padding:0 14px;border-radius:var(--dsw-radius-md,12px);font-size:14px;line-height:22px}',
        '.srb-btn-ghost{color:var(--dsw-alias-label-secondary);background:transparent}',
        '.srb-btn-outline{color:var(--dsw-alias-label-primary);background:transparent;box-shadow:inset 0 0 0 .5px var(--dsw-alias-border-l3)}',
        '.srb-btn-hollow{color:#fff;background:transparent;border:1px solid #fff}',
        '.srb-btn-hollow:focus-visible{outline-color:#fff}',
        '.srb-btn-danger{color:var(--dsw-alias-state-error-primary);background:transparent;box-shadow:inset 0 0 0 .5px color-mix(in srgb,var(--dsw-alias-state-error-primary) 36%,transparent)}',
        '.srb-btn-danger-solid{color:var(--dsw-alias-label-primary-foreground);background:var(--dsw-alias-state-error-primary)}',
        '@media (hover:hover){',
        '.srb-btn-ghost:hover:not(:disabled){color:var(--dsw-alias-label-primary);background:var(--dsw-alias-interactive-bg-hover)}',
        '.srb-btn-outline:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover)}',
        '.srb-btn-hollow:hover:not(:disabled){background:rgba(255,255,255,.08)}',
        '.srb-btn-danger:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover-danger)}',
        '.srb-btn-danger-solid:hover:not(:disabled){background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 88%,var(--dsw-alias-label-primary))}',
        '}',
        '.srb-empty,.srb-error-state{display:flex;flex-direction:column;align-items:center;justify-content:center;min-height:248px;padding:44px 28px 48px;border:.5px solid var(--dsw-alias-settings-card-stroke,var(--dsw-alias-border-l2));border-radius:var(--dsw-radius-xl,20px);background:var(--dsw-alias-settings-card-fill,var(--dsw-alias-bg-layer-2));text-align:center}',
        '.srb-state-icon{display:flex;align-items:center;justify-content:center;width:56px;height:56px;margin-bottom:12px;border-radius:50%;color:var(--dsw-alias-label-tertiary);background:var(--dsw-alias-interactive-bg-hover)}',
        '.srb-state-icon.srb-error-icon{color:var(--dsw-alias-state-error-primary);background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 9%,transparent)}',
        '.srb-state-title{margin:0;color:var(--dsw-alias-label-primary);font-size:14px;font-weight:500;line-height:22px}',
        '.srb-state-desc{max-width:340px;margin:4px 0 0;color:var(--dsw-alias-label-secondary);font-size:13px;line-height:20px}',
        '.srb-state-action{margin-top:16px}',
        '.srb-banner{display:flex;align-items:flex-start;gap:8px;margin-bottom:12px;padding:9px 12px;border-radius:var(--dsw-radius-md,12px);font-size:12px;line-height:18px}',
        '.srb-banner-success{color:var(--dsw-alias-label-primary);background:color-mix(in srgb,var(--dsw-alias-state-success-primary,#22a06b) 10%,transparent)}',
        '.srb-banner-error{color:var(--dsw-alias-state-error-primary);background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 8%,transparent)}',
        '.srb-banner-icon{display:flex;flex:none;align-items:center;justify-content:center;height:18px}',
        '.srb-skeleton-row{pointer-events:none}',
        '.srb-skeleton-block{display:flex;flex:none;width:38px;height:38px;border-radius:var(--dsw-radius-md,12px);background:var(--dsw-alias-bg-skeleton,rgba(127,127,127,.12))}',
        '.srb-skeleton-lines{display:flex;flex:1;flex-direction:column;gap:7px}',
        '.srb-skeleton-line{height:10px;border-radius:5px;background:var(--dsw-alias-bg-skeleton,rgba(127,127,127,.12))}',
        '.srb-skeleton-line-title{width:36%}',
        '.srb-skeleton-line-meta{width:23%;height:8px}',
        '.srb-skeleton-pulse{animation:srb-pulse 1.5s ease-in-out infinite}',
        '@keyframes srb-pulse{0%,100%{opacity:.55}50%{opacity:1}}',
        '.srb-footer{display:flex;align-items:flex-start;gap:6px;margin-top:auto;padding:22px 4px 6px;color:var(--dsw-alias-state-error-primary);font-size:12px;line-height:18px}',
        '.srb-footer-icon{display:flex;flex:none;height:18px;align-items:center}',
        '.srb-spinner{display:inline-block;width:12px;height:12px;flex:none;border:1.5px solid currentColor;border-top-color:transparent;border-radius:50%;animation:srb-spin .75s linear infinite}',
        '@keyframes srb-spin{to{transform:rotate(360deg)}}',
        '.srb-dialog-layer{position:fixed;inset:0;z-index:10000;display:flex;align-items:center;justify-content:center;padding:24px;background:var(--dsw-alias-bg-mask-1,rgba(0,0,0,.24));-webkit-backdrop-filter:var(--dsw-mask-blur,blur(4px));backdrop-filter:var(--dsw-mask-blur,blur(4px));animation:srb-fade-in .16s ease-out}',
        '.srb-dialog{width:min(420px,100%);padding:24px;border-radius:var(--dsw-radius-panel,28px);background:var(--dsw-alias-bg-layer-2);box-shadow:var(--dsw-elevation-prominent,0 20px 60px rgba(0,0,0,.26));animation:srb-dialog-in .16s ease-out}',
        '@keyframes srb-fade-in{from{opacity:0}to{opacity:1}}',
        '@keyframes srb-dialog-in{from{opacity:0;transform:translateY(4px) scale(.985)}to{opacity:1;transform:none}}',
        '.srb-dialog-icon{display:flex;align-items:center;justify-content:center;width:40px;height:40px;margin-bottom:14px;border-radius:50%;color:var(--dsw-alias-state-error-primary);background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 10%,transparent)}',
        '.srb-dialog-title{margin:0;color:var(--dsw-alias-label-primary);font-size:16px;font-weight:500;line-height:24px}',
        '.srb-dialog-desc{margin:8px 0 0;color:var(--dsw-alias-label-primary);font-size:14px;line-height:22px}',
        '.srb-dialog-session{display:flex;align-items:center;gap:8px;margin-top:14px;padding:9px 12px;border-radius:var(--dsw-radius-md,12px);color:var(--dsw-alias-label-primary);background:var(--dsw-alias-interactive-bg-hover);font-size:13px;font-weight:500;line-height:20px}',
        '.srb-dialog-session-icon{display:flex;flex:none;align-items:center;color:var(--dsw-alias-label-secondary)}',
        '.srb-dialog-session-name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
        '.srb-dialog-note{margin:12px 0 0;color:var(--dsw-alias-state-error-primary);font-size:12px;line-height:18px}',
        '.srb-dialog-actions{display:flex;justify-content:flex-end;gap:8px;margin-top:24px}',
        '@media (max-width:560px){.srb-row{align-items:flex-start;flex-wrap:wrap}.srb-row-body{padding-top:1px}.srb-row-actions{width:100%;padding-left:50px;margin-top:-3px}.srb-dialog-layer{padding:16px}}',
        '@media (prefers-reduced-motion:reduce){.srb-skeleton-pulse,.srb-dialog-layer,.srb-dialog{animation:none}.srb-spinner{animation-duration:1.5s}}',
      ].join('\n')

      function SvgIcon(props) {
        var size = props.size || 16
        return h('svg', {
          width: size, height: size, viewBox: '0 0 24 24', fill: 'none',
          stroke: 'currentColor', strokeWidth: props.strokeWidth || 1.75,
          strokeLinecap: 'round', strokeLinejoin: 'round',
          'aria-hidden': 'true', focusable: 'false', style: { display: 'block', flex: 'none' },
        }, props.children)
      }

      function TrashIcon(props) {
        return h(SvgIcon, props,
          h('path', { d: 'M4 7h16' }),
          h('path', { d: 'M9 7V4.8c0-.72.58-1.3 1.3-1.3h3.4c.72 0 1.3.58 1.3 1.3V7' }),
          h('path', { d: 'M6.7 7l.9 12.1c.08 1.1.9 1.9 2 1.9h4.8c1.1 0 1.92-.8 2-1.9L18.3 7' }),
          h('path', { d: 'M10 11v5.5M14 11v5.5' })
        )
      }

      function ClockIcon(props) {
        return h(SvgIcon, props,
          h('circle', { cx: 12, cy: 12, r: 9 }),
          h('path', { d: 'M12 7v5l3.2 2' })
        )
      }

      function CheckIcon(props) {
        return h(SvgIcon, props, h('path', { d: 'M5 12.5l4.2 4.2L19 7' }))
      }

      function AlertIcon(props) {
        return h(SvgIcon, props,
          h('circle', { cx: 12, cy: 12, r: 9 }),
          h('path', { d: 'M12 7.5v5.2M12 16.4v.1' })
        )
      }

      function MessageIcon(props) {
        return h(SvgIcon, props,
          h('path', { d: 'M5 6.5A2.5 2.5 0 0 1 7.5 4h9A2.5 2.5 0 0 1 19 6.5v6a2.5 2.5 0 0 1-2.5 2.5H11l-4.3 3.3c-.5.4-.7.1-.7-.4V6.5z' })
        )
      }

      function RecycleIcon(props) {
        var size = props.size || 16
        return h(TrashIcon, { size: size })
      }

      function installStyles() {
        if (document.getElementById(STYLE_ID)) return function () {}
        var style = document.createElement('style')
        style.id = STYLE_ID
        style.textContent = STYLESHEET
        document.head.appendChild(style)
        return function () { style.remove() }
      }

      function trashedRowCss(items) {
        var selectors = []
        ;(items || []).forEach(function (item) {
          var sessionId = item && item.sessionId
          if (typeof sessionId !== 'string' || !sessionId) return
          var rowKey = 'session:' + sessionId
          var escaped = typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
            ? CSS.escape(rowKey)
            : rowKey.replace(/["\\]/g, '\\$&')
          selectors.push('[data-row-key="' + escaped + '"]')
        })
        if (!selectors.length) return ''
        // Deleting uses Harness's built-in archive state so the normal view and
        // the archive history stay intact. Harness also offers a persisted
        // "show archived" sidebar mode, where archived rows remain visible by
        // design. Hide recycle-bin sessions there too; restoring removes the
        // matching rule, and the session becomes visible again.
        return selectors.join(',') + '{display:none!important}'
      }

      function installTrashedRowHiding() {
        var style = document.createElement('style')
        style.id = HIDE_STYLE_ID
        style.setAttribute('data-dsh-session-recycle-bin', 'hide-trashed')
        document.head.appendChild(style)
        function update() {
          style.textContent = trashedRowCss((binStore.getState().hiddenIds || []).map(function (sessionId) {
            return { sessionId: sessionId }
          }))
        }
        update()
        var unsubscribe = binStore.subscribe(update)
        return function () {
          unsubscribe()
          style.remove()
        }
      }

      function RpcError(code, message, status) {
        var error = new Error(message || code)
        error.name = 'RecycleBinRpcError'
        error.code = code
        error.status = status || 0
        return error
      }

      async function rpc(action, payload) {
        var response
        try {
          response = await fetch(ROUTE, {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(Object.assign({ action: action }, payload || {})),
          })
        } catch (error) {
          throw RpcError('NETWORK_ERROR', error && error.message)
        }
        var data = null
        try { data = await response.json() } catch (error) { data = null }
        if (!response.ok || !data || data.ok !== true) {
          var info = data && data.error
          if (info && typeof info.code === 'string') {
            throw RpcError(info.code, info.message, response.status)
          }
          throw RpcError(response.status === 404 ? 'NOT_FOUND' : 'BAD_RESPONSE', 'HTTP ' + response.status, response.status)
        }
        return data
      }

      function errorText(error) {
        var code = error && error.code ? error.code : 'default'
        var key = 'error.' + code
        var message = translate(key)
        if (!message || message === key) message = translate('error.default')
        return message
      }

      function format(template, vars) {
        return String(template).replace(/\{(\w+)\}/g, function (match, name) {
          return vars && Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : match
        })
      }

      function createStore(reconcileArchived, refreshSessions) {
        var state = {
          loaded: false,
          loading: false,
          refreshing: false,
          items: [],
          hiddenIds: [],
          retentionDays: 30,
          serverNow: Date.now(),
          fetchedAt: Date.now(),
          error: null,
        }
        var listeners = new Set()
        var requestVersion = 0
        var appliedVersion = 0
        var knownBinIds = new Set()
        var pendingArchiveSync = new Set()
        var heldHiddenIds = new Set()

        function hiddenIdsFor(items) {
          var ids = new Set(heldHiddenIds)
          ;(items || []).forEach(function (item) {
            if (item && typeof item.sessionId === 'string' && item.sessionId) ids.add(item.sessionId)
          })
          return Array.from(ids)
        }

        // Keep the row hidden through the next paint after the official models
        // have refreshed, so React can remove the stale sidebar row first.
        function afterNextPaint() {
          return new Promise(function (resolve) {
            var settled = false
            function finish() {
              if (settled) return
              settled = true
              resolve()
            }
            if (typeof requestAnimationFrame === 'function') {
              requestAnimationFrame(function () { requestAnimationFrame(finish) })
              // Background windows pause animation frames; still let a retry
              // complete without requiring the user to focus the window.
              setTimeout(finish, 100)
            } else {
              setTimeout(finish, 50)
            }
          })
        }

        // A purge is performed by the plugin host, so notify the official
        // workspace and session-list models as well. Unarchive is idempotent
        // and refreshes the complete archive set. A session refresh is needed
        // because the host list lives in this window's SessionManager and a
        // deleted row would otherwise remain as a stale "未分组" entry.
        async function flushArchiveSync() {
          if (typeof reconcileArchived !== 'function') {
            pendingArchiveSync.clear()
            return
          }
          var pending = Array.from(pendingArchiveSync)
          for (var i = 0; i < pending.length; i++) {
            var sessionId = pending[i]
            try {
              await reconcileArchived(sessionId)
              pendingArchiveSync.delete(sessionId)
            } catch (error) {
              // Keep it pending; a focus/interval refresh will retry.
            }
          }
        }

        async function releaseHeldIds() {
          var release = []
          heldHiddenIds.forEach(function (sessionId) {
            if (!pendingArchiveSync.has(sessionId) && !knownBinIds.has(sessionId)) release.push(sessionId)
          })
          if (!release.length) return
          await afterNextPaint()
          var changed = false
          release.forEach(function (sessionId) {
            if (heldHiddenIds.has(sessionId) && !pendingArchiveSync.has(sessionId) && !knownBinIds.has(sessionId)) {
              heldHiddenIds.delete(sessionId)
              changed = true
            }
          })
          if (changed) set({ hiddenIds: hiddenIdsFor(state.items) })
        }

        function set(patch) {
          state = Object.assign({}, state, patch)
          listeners.forEach(function (listener) {
            try { listener() } catch (error) { /* one view must not break other subscribers */ }
          })
        }

        async function refresh(options) {
          var quiet = !!(options && options.quiet)
          var version = ++requestVersion
          if (!state.loaded) set({ loading: true, refreshing: false })
          else if (!quiet) set({ refreshing: true })
          try {
            var data = await rpc('list', {})
            if (version < appliedVersion) return state
            appliedVersion = version
            var nextItems = Array.isArray(data.items) ? data.items : []
            var nextIds = new Set(nextItems.map(function (item) { return item && item.sessionId }))
            // Keep hiding rows that just left the bin until the official
            // workspace and session lists have caught up with the removal.
            knownBinIds.forEach(function (sessionId) {
              if (!nextIds.has(sessionId)) {
                pendingArchiveSync.add(sessionId)
                heldHiddenIds.add(sessionId)
              }
            })
            nextIds.forEach(function (sessionId) {
              pendingArchiveSync.delete(sessionId)
              heldHiddenIds.delete(sessionId)
            })
            knownBinIds = nextIds
            set({
              items: nextItems,
              hiddenIds: hiddenIdsFor(nextItems),
              retentionDays: typeof data.retentionDays === 'number' ? data.retentionDays : 30,
              serverNow: typeof data.now === 'number' ? data.now : Date.now(),
              fetchedAt: Date.now(),
              loaded: true,
              loading: false,
              refreshing: false,
              error: null,
            })
            await flushArchiveSync()
            var sessionsRefreshed = true
            if (typeof refreshSessions === 'function') {
              try {
                await refreshSessions()
              } catch (error) {
                sessionsRefreshed = false
                // The bin still loaded correctly. A later focus/interval
                // refresh retries the authoritative session-list refresh.
              }
            }
            if (sessionsRefreshed) await releaseHeldIds()
          } catch (error) {
            if (version < appliedVersion) return state
            appliedVersion = version
            set({
              loaded: true,
              loading: false,
              refreshing: false,
              error: error && error.code ? error.code : 'NETWORK_ERROR',
            })
          }
          return state
        }

        async function mutate(action, payload) {
          var data = await rpc(action, payload)
          if (action === 'restore' || action === 'purge') {
            // Update the settings list, but keep the sidebar row hidden until
            // both official models below have caught up with this result.
            var version = ++requestVersion
            appliedVersion = version
            heldHiddenIds.add(payload.sessionId)
            var remaining = state.items.filter(function (item) { return item.sessionId !== payload.sessionId })
            set({
              items: remaining,
              hiddenIds: hiddenIdsFor(remaining),
              loaded: true,
              loading: false,
              refreshing: false,
              error: null,
            })
          }
          await refresh({ quiet: true })
          return data
        }

        return {
          getState: function () { return state },
          subscribe: function (listener) {
            listeners.add(listener)
            return function () { listeners.delete(listener) }
          },
          refresh: refresh,
          mutate: mutate,
        }
      }

      function useBinStore(store) {
        var forceRender = React.useReducer(function (value) { return value + 1 }, 0)[1]
        React.useEffect(function () {
          return store.subscribe(forceRender)
        }, [store])
        return store.getState()
      }

      function itemTitle(item) {
        return item && typeof item.title === 'string' && item.title.trim() ? item.title : translate('item.untitled')
      }

      function dateText(ms) {
        try {
          return new Intl.DateTimeFormat(translate('date.locale'), { year: 'numeric', month: 'short', day: 'numeric' }).format(new Date(ms))
        } catch (error) {
          return new Date(ms).toLocaleDateString()
        }
      }

      function remainingDays(item, state) {
        var estimatedNow = state.serverNow + Math.max(0, Date.now() - state.fetchedAt)
        return Math.max(0, Math.ceil((item.expiresAt - estimatedNow) / DAY_MS))
      }

      function itemMeta(item, state) {
        var days = remainingDays(item, state)
        var remaining = days <= 0 ? translate('item.expiring') : (days === 1 ? translate('item.remainingOne') : format(translate('item.remaining'), { n: days }))
        return translate('item.deletedOn') + ' ' + dateText(item.deletedAt) + ' · ' + remaining
      }

      function Banner(props) {
        var notice = props.notice
        if (!notice) return null
        var success = notice.kind === 'success'
        return h('div', {
          className: 'srb-banner ' + (success ? 'srb-banner-success' : 'srb-banner-error'),
          role: success ? 'status' : 'alert',
          'aria-live': success ? 'polite' : 'assertive',
          'data-srb-notice': notice.kind,
        },
          h('span', { className: 'srb-banner-icon' }, success ? h(CheckIcon, { size: 14 }) : h(AlertIcon, { size: 14 })),
          h('span', null, notice.text)
        )
      }

      function Skeleton() {
        var rows = [0, 1, 2]
        return h('div', { className: 'srb-card', role: 'status', 'aria-label': translate('loading.label'), 'aria-busy': 'true' },
          rows.map(function (key) {
            return h('div', { className: 'srb-row srb-skeleton-row', key: key },
              h('span', { className: 'srb-skeleton-block srb-skeleton-pulse' }),
              h('span', { className: 'srb-skeleton-lines' },
                h('span', { className: 'srb-skeleton-line srb-skeleton-line-title srb-skeleton-pulse' }),
                h('span', { className: 'srb-skeleton-line srb-skeleton-line-meta srb-skeleton-pulse' })
              )
            )
          })
        )
      }

      function EmptyState() {
        return h('div', { className: 'srb-empty', 'data-srb-empty': 'true' },
          h('div', { className: 'srb-state-icon' }, h(TrashIcon, { size: 26 })),
          h('h3', { className: 'srb-state-title' }, translate('empty.title')),
          h('p', { className: 'srb-state-desc' }, translate('empty.description'))
        )
      }

      function ErrorState(props) {
        return h('div', { className: 'srb-empty srb-error-state', role: 'alert', 'data-srb-error-state': props.code || 'default' },
          h('div', { className: 'srb-state-icon srb-error-icon' }, h(AlertIcon, { size: 26 })),
          h('h3', { className: 'srb-state-title' }, translate('error.title')),
          h('p', { className: 'srb-state-desc' }, errorText({ code: props.code })),
          h('div', { className: 'srb-state-action' },
            h('button', { type: 'button', className: 'srb-btn srb-btn-outline', onClick: props.onRetry, disabled: props.retrying, 'data-srb-action': 'retry' },
              props.retrying ? h('span', { className: 'srb-spinner' }) : null,
              translate('action.retry')
            )
          )
        )
      }

      function ConfirmDialog(props) {
        var item = props.item
        var busy = props.busy
        var cancelRef = React.useRef(null)
        var confirmRef = React.useRef(null)
        var previousFocus = React.useRef(null)

        React.useEffect(function () {
          previousFocus.current = document.activeElement
          if (cancelRef.current) cancelRef.current.focus()
          return function () {
            if (previousFocus.current && typeof previousFocus.current.focus === 'function') {
              previousFocus.current.focus()
            }
          }
        }, [])

        React.useEffect(function () {
          function onKeyDown(event) {
            if (event.key === 'Escape') {
              event.preventDefault()
              event.stopPropagation()
              if (!busy) props.onCancel()
              return
            }
            if (event.key === 'Tab') {
              var first = cancelRef.current
              var last = confirmRef.current
              if (!first || !last) return
              if (event.shiftKey && document.activeElement === first) {
                event.preventDefault()
                last.focus()
              } else if (!event.shiftKey && document.activeElement === last) {
                event.preventDefault()
                first.focus()
              }
            }
          }
          document.addEventListener('keydown', onKeyDown, true)
          return function () { document.removeEventListener('keydown', onKeyDown, true) }
        }, [busy, props.onCancel])

        return h('div', {
          className: 'srb-dialog-layer',
          onMouseDown: function (event) { if (event.target === event.currentTarget && !busy) props.onCancel() },
        },
          h('div', {
            className: 'srb-dialog', role: 'alertdialog', 'aria-modal': 'true',
            'aria-labelledby': 'srb-confirm-title', 'aria-describedby': 'srb-confirm-desc',
          },
            h('div', { className: 'srb-dialog-icon' }, h(TrashIcon, { size: 21 })),
            h('h2', { className: 'srb-dialog-title', id: 'srb-confirm-title' }, translate('confirm.title')),
            h('p', { className: 'srb-dialog-desc', id: 'srb-confirm-desc' }, translate('confirm.description')),
            h('div', { className: 'srb-dialog-session' },
              h('span', { className: 'srb-dialog-session-icon' }, h(MessageIcon, { size: 16 })),
              h('span', { className: 'srb-dialog-session-name' }, itemTitle(item))
            ),
            h('p', { className: 'srb-dialog-note' }, translate('confirm.note')),
            h('div', { className: 'srb-dialog-actions' },
              h('button', {
                type: 'button', ref: cancelRef, className: 'srb-btn srb-btn-ghost srb-btn-md',
                disabled: busy, onClick: props.onCancel, 'data-srb-action': 'cancel-purge',
              }, translate('action.cancel')),
              h('button', {
                type: 'button', ref: confirmRef, className: 'srb-btn srb-btn-danger-solid srb-btn-md',
                disabled: busy, onClick: props.onConfirm, 'data-srb-action': 'confirm-purge',
              }, busy ? h('span', { className: 'srb-spinner' }) : null, busy ? translate('action.purging') : translate('action.purge'))
            )
          )
        )
      }

      function RecycleBinSettings() {
        var state = useBinStore(binStore)
        var pendingState = React.useState(null)
        var pending = pendingState[0]
        var setPending = pendingState[1]
        var dialogState = React.useState(null)
        var dialogItem = dialogState[0]
        var setDialogItem = dialogState[1]
        var noticeState = React.useState(null)
        var notice = noticeState[0]
        var setNotice = noticeState[1]
        var mounted = React.useRef(true)

        React.useEffect(function () {
          mounted.current = true
          return function () { mounted.current = false }
        }, [])

        React.useEffect(function () {
          binStore.refresh({ quiet: state.loaded })
          var timer = setInterval(function () {
            if (document.visibilityState === 'visible') binStore.refresh({ quiet: true })
          }, 60 * 1000)
          function onVisibility() {
            if (document.visibilityState === 'visible') binStore.refresh({ quiet: true })
          }
          document.addEventListener('visibilitychange', onVisibility)
          return function () {
            clearInterval(timer)
            document.removeEventListener('visibilitychange', onVisibility)
          }
        }, [])

        React.useEffect(function () {
          if (!notice || notice.kind !== 'success') return undefined
          var timer = setTimeout(function () {
            if (mounted.current) setNotice(null)
          }, 3600)
          return function () { clearTimeout(timer) }
        }, [notice])

        async function restore(item) {
          if (pending || dialogItem) return
          setNotice(null)
          setPending({ id: item.sessionId, action: 'restore' })
          try {
            await binStore.mutate('restore', { sessionId: item.sessionId })
            if (mounted.current) setNotice({ kind: 'success', text: translate('notice.restored') })
          } catch (error) {
            if (mounted.current) setNotice({ kind: 'error', text: errorText(error) })
          } finally {
            if (mounted.current) setPending(null)
          }
        }

        async function purgeConfirmed() {
          var item = dialogItem
          if (!item || pending) return
          setNotice(null)
          setPending({ id: item.sessionId, action: 'purge' })
          try {
            await binStore.mutate('purge', { sessionId: item.sessionId })
            if (mounted.current) {
              setDialogItem(null)
              setNotice({ kind: 'success', text: translate('notice.purged') })
            }
          } catch (error) {
            if (mounted.current) {
              setDialogItem(null)
              setNotice({ kind: 'error', text: errorText(error) })
            }
          } finally {
            if (mounted.current) setPending(null)
          }
        }

        var cancelDialog = React.useCallback(function () {
          if (!(pending && pending.action === 'purge')) setDialogItem(null)
        }, [pending])

        var hasItems = state.items.length > 0
        var content
        if (!state.loaded && state.loading) {
          content = h(Skeleton)
        } else if (state.error && !hasItems) {
          content = h(ErrorState, { code: state.error, onRetry: function () { binStore.refresh() }, retrying: state.loading || state.refreshing })
        } else if (!hasItems) {
          content = h(EmptyState)
        } else {
          content = h('div', { className: 'srb-card', role: 'list', 'aria-label': translate('settings.title') },
            state.items.map(function (item) {
              var restoring = pending && pending.id === item.sessionId && pending.action === 'restore'
              var purging = pending && pending.id === item.sessionId && pending.action === 'purge'
              var rowBusy = !!(restoring || purging)
              return h('div', { className: 'srb-row', role: 'listitem', key: item.sessionId, 'data-srb-session-id': item.sessionId },
                h('div', { className: 'srb-item-icon' }, h(TrashIcon, { size: 18 })),
                h('div', { className: 'srb-row-body' },
                  h('div', { className: 'srb-row-title', title: itemTitle(item) }, itemTitle(item)),
                  h('div', { className: 'srb-row-meta' }, itemMeta(item, state))
                ),
                h('div', { className: 'srb-row-actions' },
                  h('button', {
                    type: 'button', className: 'srb-btn srb-btn-hollow',
                    disabled: rowBusy || !!pending || !!dialogItem,
                    onClick: function () { restore(item) },
                    'data-srb-action': 'restore',
                  }, restoring ? h('span', { className: 'srb-spinner' }) : null, restoring ? translate('action.restoring') : translate('action.restore')),
                  h('button', {
                    type: 'button', className: 'srb-btn srb-btn-danger',
                    disabled: rowBusy || !!pending || !!dialogItem,
                    onClick: function () { setNotice(null); setDialogItem(item) },
                    'data-srb-action': 'purge',
                  }, purging ? h('span', { className: 'srb-spinner' }) : null, purging ? translate('action.purging') : translate('action.purge'))
                )
              )
            })
          )
        }

        return h('section', { className: 'srb-page', 'data-dsh-recycle-bin': 'page', 'aria-labelledby': 'srb-settings-title' },
          h('header', { className: 'srb-header' },
            h('div', null,
              h('h2', { className: 'srb-title', id: 'srb-settings-title' }, translate('settings.title')),
              h('p', { className: 'srb-subtitle' }, translate('settings.subtitle'))
            )
          ),
          h('div', { className: 'srb-main' },
            h(Banner, { notice: notice }),
            content
          ),
          h('div', { className: 'srb-footer', 'data-srb-retention-note': 'true' },
            h('span', { className: 'srb-footer-icon' }, h(ClockIcon, { size: 13 })),
            h('span', null, translate('footer.retention'))
          ),
          dialogItem ? h(ConfirmDialog, {
            item: dialogItem,
            busy: !!(pending && pending.id === dialogItem.sessionId && pending.action === 'purge'),
            onCancel: cancelDialog,
            onConfirm: purgeConfirmed,
          }) : null
        )
      }

      function registerMenu(ctx) {
        var disposeIcon = ctx.slots.register({ name: 'contextMenu.icon', key: ICON_KEY }, TrashIcon)
        var disposeMenu = ctx.contextMenus.register({
          id: MENU_ID,
          target: 'session',
          order: 700,
          resolve: function (target) {
            if (!target || typeof target.sessionId !== 'string' || !target.sessionId) return []
            return [{
              id: MENU_ID,
              label: translate('menu.delete'),
              icon: { key: ICON_KEY },
              danger: true,
              afterContent: true,
              separatorBefore: false,
              failureLabel: translate('menu.fail'),
              run: async function () {
                await rpc('trash', { sessionId: target.sessionId, title: typeof target.displayTitle === 'string' ? target.displayTitle : '' })
                await binStore.refresh({ quiet: true })
              },
            }]
          },
        })
        return function () {
          try { disposeMenu() } catch (error) { /* already released */ }
          try { disposeIcon() } catch (error) { /* already released */ }
        }
      }

      function apply(ctx) {
        var workspaces = typeof ctx.get === 'function' ? ctx.get('workspaces') : ctx.workspaces
        var sessions = typeof ctx.get === 'function' ? ctx.get('sessions') : ctx.sessions
        binStore = createStore(
          workspaces && typeof workspaces.unarchiveSession === 'function'
            ? function (sessionId) { return workspaces.unarchiveSession(sessionId) }
            : null,
          sessions && typeof sessions.refresh === 'function'
            ? function () { return sessions.refresh() }
            : null,
        )
        translate = ctx.locale.bind(NS)
        ctx.effect(function () { return ctx.locale.register(NS, MESSAGES) }, 'dsh-session-recycle-bin: locale')
        ctx.effect(installStyles, 'dsh-session-recycle-bin: styles')
        ctx.effect(installTrashedRowHiding, 'dsh-session-recycle-bin: hide trashed sessions')
        ctx.effect(function () { return registerMenu(ctx) }, 'dsh-session-recycle-bin: session menu')

        ctx.slots.inject('settings.section.icon', function () {
          return ctx.slots.register({
            name: 'settings.section.icon', id: SETTINGS_ID, order: 70,
            label: function () { return translate('settings.title') },
          }, RecycleIcon)
        })
        ctx.slots.inject('settings.section', function () {
          return ctx.slots.register({
            name: 'settings.section', id: SETTINGS_ID, order: 70,
            label: function () { return translate('settings.title') }, locale: NS,
          }, RecycleBinSettings)
        })

        void binStore.refresh({ quiet: true })
        if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
          ctx.effect(function () {
            function sync() { void binStore.refresh({ quiet: true }) }
            window.addEventListener('focus', sync)
            var timer = setInterval(sync, 60 * 1000)
            return function () {
              window.removeEventListener('focus', sync)
              clearInterval(timer)
            }
          }, 'dsh-session-recycle-bin: sidebar sync')
        }
      }

      return { inject: ['slots', 'locale', 'contextMenus', 'workspaces', 'sessions'], apply: apply }
    },
  })
})()
