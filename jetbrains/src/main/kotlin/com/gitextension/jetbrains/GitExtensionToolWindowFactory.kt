package com.gitextension.jetbrains

import com.intellij.openapi.project.Project
import com.intellij.openapi.wm.ToolWindow
import com.intellij.openapi.wm.ToolWindowFactory
import com.intellij.ui.components.JBLabel
import com.intellij.ui.content.ContentFactory
import com.intellij.ui.jcef.JBCefApp
import javax.swing.JPanel
import java.awt.BorderLayout

/**
 * Registers the "Git Extension" tool window.
 *
 * When JCEF (Chromium Embedded Framework) is available the tool window
 * hosts the full commit-graph webview.  When JCEF is absent (e.g. some
 * JetBrains Remote Development builds) it degrades gracefully to a
 * static message.
 */
class GitExtensionToolWindowFactory : ToolWindowFactory {

    override fun createToolWindowContent(project: Project, toolWindow: ToolWindow) {
        val content = if (JBCefApp.isSupported()) {
            val panel = CommitGraphBrowserPanel(project)
            ContentFactory.getInstance().createContent(panel.component, "Commit Graph", false)
        } else {
            val fallback = JPanel(BorderLayout())
            fallback.add(
                JBLabel("<html>JCEF is not available in this IDE build.<br>" +
                        "The commit graph requires a JetBrains IDE with the bundled JDK.</html>"),
                BorderLayout.CENTER,
            )
            ContentFactory.getInstance().createContent(fallback, "Commit Graph", false)
        }
        toolWindow.contentManager.addContent(content)
    }

    override fun shouldBeAvailable(project: Project): Boolean = true
}
