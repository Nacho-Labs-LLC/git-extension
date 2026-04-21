package com.gitextension.jetbrains

import com.intellij.openapi.application.ApplicationManager
import com.intellij.openapi.diagnostic.Logger
import com.intellij.openapi.project.Project
import com.intellij.ui.jcef.JBCefBrowser
import com.intellij.ui.jcef.JBCefBrowserBase
import com.intellij.ui.jcef.JBCefJSQuery
import git4idea.repo.GitRepositoryManager
import org.cef.browser.CefBrowser
import org.cef.browser.CefFrame
import org.cef.handler.CefLoadHandlerAdapter
import javax.swing.JComponent

/**
 * JCEF browser panel that hosts the commit-graph webview.
 *
 * Reuses the same HTML/JS/CSS from the VS Code extension (T-012), bridging
 * the VS Code postMessage API via a JCEF JS query shim.
 */
class CommitGraphBrowserPanel(private val project: Project) {

    companion object {
        private val LOG = Logger.getInstance(CommitGraphBrowserPanel::class.java)
        private const val INITIAL_PAGE = 500
        private const val MORE_PAGE = 200
    }

    private val browser = JBCefBrowser()
    val component: JComponent = browser.component

    /** JBCefJSQuery bridges JS → Kotlin messages. */
    private val jsQuery = JBCefJSQuery.create(browser as JBCefBrowserBase)

    private val repoRoot: String by lazy {
        GitRepositoryManager.getInstance(project).repositories
            .firstOrNull()?.root?.path
            ?: project.basePath
            ?: ""
    }

    private var loadedCount = 0
    private var hasMore = true

    init {
        setupQueryHandler()
        setupLoadHandler()
        browser.loadHTML(buildHtml(), "about:blank")
    }

    // ── Setup ──────────────────────────────────────────────────────────────────

    private fun setupQueryHandler() {
        jsQuery.addHandler { msgJson ->
            ApplicationManager.getApplication().executeOnPooledThread { handleMessage(msgJson) }
            JBCefJSQuery.Response(null)
        }
    }

    private fun setupLoadHandler() {
        browser.jbCefClient.addLoadHandler(object : CefLoadHandlerAdapter() {
            override fun onLoadEnd(b: CefBrowser, frame: CefFrame, httpStatusCode: Int) {
                if (!frame.isMain) return
                // Wire the JCEF query function to window.__jbPostMessage
                val injection = jsQuery.inject("msgJson")
                b.executeJavaScript(
                    "window.__jbPostMessage = function(msgJson) { $injection };",
                    "", 0
                )
            }
        }, browser.cefBrowser)
    }

    // ── Message handling (background thread) ──────────────────────────────────

    private fun handleMessage(json: String) {
        val type = extractString(json, "type") ?: return
        when (type) {
            "ready" -> {
                loadedCount = 0; hasMore = true
                fetchAndPost("init")
            }
            "loadMore" -> {
                if (hasMore) fetchAndPost("append")
            }
            "selectCommit" -> {
                val sha = extractString(json, "sha") ?: return
                val detail = GitDataService.getCommitDetail(repoRoot, sha)
                postToJS(buildString {
                    append("{\"type\":\"commitDetail\"")
                    append(",\"sha\":"); append(GitDataService.jstr(sha))
                    append(",\"detail\":"); append(GitDataService.jstr(detail))
                    append("}")
                })
            }
            "gitAction" -> {
                val action = extractString(json, "action") ?: return
                val sha = extractString(json, "sha") ?: return
                CommitActions.execute(project, repoRoot, action, sha)
            }
        }
    }

    private fun fetchAndPost(kind: String) {
        val maxCount = if (kind == "init") INITIAL_PAGE else MORE_PAGE
        val skip = if (kind == "init") { loadedCount = 0; 0 } else loadedCount

        val commits = GitDataService.getLog(repoRoot, maxCount, skip)
        val refsMap = GitDataService.getRefs(repoRoot)
        val rows = GitDataService.computeLayout(commits, refsMap)

        if (commits.isEmpty()) { hasMore = false }
        else {
            loadedCount += commits.size
            hasMore = commits.size == maxCount
        }

        val repoName = repoRoot.substringAfterLast('/').substringAfterLast('\\')
        val rowsJson = GitDataService.rowsToJson(rows)

        val msg = if (kind == "init") {
            """{"type":"init","repoName":${GitDataService.jstr(repoName)},"rows":$rowsJson,"hasMore":$hasMore}"""
        } else {
            """{"type":"append","rows":$rowsJson,"hasMore":$hasMore}"""
        }
        postToJS(msg)
    }

    // ── JS communication ──────────────────────────────────────────────────────

    /**
     * Send a JSON message to the webview by calling [window.__jbReceive].
     * The message is dispatched as a window "message" event so main.js
     * receives it via its existing `window.addEventListener('message', ...)`.
     */
    private fun postToJS(json: String) {
        // Escape backslashes and single-quotes for the JS string literal
        val escaped = json.replace("\\", "\\\\").replace("'", "\\'")
        browser.cefBrowser.executeJavaScript(
            "if(window.__jbReceive)window.__jbReceive('$escaped');",
            "", 0
        )
    }

    // ── HTML building ─────────────────────────────────────────────────────────

    private fun buildHtml(): String {
        val mainJs = loadResource("/webview/main.js")
        val mainCss = loadResource("/webview/style.css")

        return """<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width,initial-scale=1.0">
  <title>Commit Graph</title>
  <style>$mainCss</style>
  <style>${jetbrainsThemeCss()}</style>
</head>
<body>
  <div id="app">
    <div id="loading" class="loading-indicator">Loading commit graph…</div>
  </div>
  <script>
  // ── JetBrains JCEF shim ── provides fake VS Code API before main.js loads
  (function() {
    window.__jbPostMessage = function(msg) {
      // Placeholder — overwritten by the load handler after page load
      console.warn('[jb-shim] postMessage called before JCEF query installed', msg);
    };
    window.__jbReceive = function(msgJson) {
      var msg = JSON.parse(msgJson);
      window.dispatchEvent(new MessageEvent('message', { data: msg }));
    };
    window.acquireVsCodeApi = function() {
      return {
        postMessage: function(msg) { window.__jbPostMessage(JSON.stringify(msg)); },
        getState: function() { return undefined; },
        setState: function() {},
      };
    };
  })();
  </script>
  <script>$mainJs</script>
  <script>
  // ── Right-click context menu ──────────────────────────────────────────────
  document.addEventListener('contextmenu', function(e) {
    var row = e.target.closest('tr[data-sha]');
    if (!row) return;
    e.preventDefault();
    showCtxMenu(e.clientX, e.clientY, row.dataset.sha);
  });
  function showCtxMenu(x, y, sha) {
    var prev = document.getElementById('__ctx_menu');
    if (prev) prev.remove();
    var menu = document.createElement('div');
    menu.id = '__ctx_menu';
    Object.assign(menu.style, {
      position:'fixed', left:x+'px', top:y+'px', zIndex:'9999',
      background:'var(--color-bg,#1e1e1e)', border:'1px solid var(--color-border,#555)',
      borderRadius:'4px', padding:'4px 0', minWidth:'170px',
      boxShadow:'0 4px 12px rgba(0,0,0,.5)'
    });
    var items = [
      {a:'checkout',    l:'Checkout'},
      {a:'cherryPick',  l:'Cherry Pick'},
      {a:'revert',      l:'Revert Commit'},
      null,
      {a:'reset_soft',  l:'Reset — Soft'},
      {a:'reset_mixed', l:'Reset — Mixed'},
      {a:'reset_hard',  l:'Reset — Hard'},
      null,
      {a:'createBranch',l:'Create Branch Here…'},
      {a:'createTag',   l:'Create Tag Here…'},
    ];
    items.forEach(function(item) {
      if (!item) {
        var sep = document.createElement('div');
        sep.style.cssText = 'border-top:1px solid var(--color-border,#555);margin:3px 0';
        menu.appendChild(sep); return;
      }
      var btn = document.createElement('div');
      btn.textContent = item.l;
      btn.style.cssText = 'padding:5px 14px;cursor:pointer;white-space:nowrap;font-size:var(--font-size,13px)';
      btn.onmouseenter = function(){ btn.style.background = 'var(--color-bg-hover,rgba(255,255,255,.1))'; };
      btn.onmouseleave = function(){ btn.style.background = ''; };
      btn.onclick = function() {
        menu.remove();
        window.__jbPostMessage(JSON.stringify({type:'gitAction',action:item.a,sha:sha}));
      };
      menu.appendChild(btn);
    });
    document.body.appendChild(menu);
    setTimeout(function() {
      document.addEventListener('click', function h(){ menu.remove(); document.removeEventListener('click',h); });
    }, 10);
  }
  </script>
</body>
</html>"""
    }

    private fun jetbrainsThemeCss(): String {
        // Override --vscode-* variables with JetBrains UIManager colors
        // so the existing style.css works without modification
        val bg = javax.swing.UIManager.getColor("Panel.background")
        val fg = javax.swing.UIManager.getColor("Label.foreground")
        val sel = javax.swing.UIManager.getColor("List.selectionBackground")
        val selFg = javax.swing.UIManager.getColor("List.selectionForeground")

        fun java.awt.Color?.toHex() = if (this == null) null
            else "#%02x%02x%02x".format(red, green, blue)

        return buildString {
            append(":root {")
            bg.toHex()?.let { append("--vscode-editor-background:$it;") }
            fg.toHex()?.let { append("--vscode-foreground:$it;") }
            sel.toHex()?.let { append("--vscode-list-activeSelectionBackground:$it;") }
            selFg.toHex()?.let { append("--vscode-list-activeSelectionForeground:$it;") }
            append("}")
        }
    }

    private fun loadResource(path: String): String =
        javaClass.getResourceAsStream(path)?.bufferedReader(Charsets.UTF_8)?.readText() ?: ""

    // ── Simple JSON extraction (avoids adding a JSON library dependency) ──────

    private fun extractString(json: String, key: String): String? {
        val pattern = "\"$key\"\\s*:\\s*\"((?:[^\"\\\\]|\\\\.)*)\"".toRegex()
        return pattern.find(json)?.groupValues?.get(1)?.replace("\\\"", "\"")
    }
}
