@file:Suppress("UnstableApiUsage")

package com.gitextension.jetbrains.blame

import com.intellij.codeInsight.hints.FactoryInlayHintsCollector
import com.intellij.codeInsight.hints.ImmediateConfigurable
import com.intellij.codeInsight.hints.InlayHintsCollector
import com.intellij.codeInsight.hints.InlayHintsPassFactory
import com.intellij.codeInsight.hints.InlayHintsProvider
import com.intellij.codeInsight.hints.InlayHintsSink
import com.intellij.codeInsight.hints.NoSettings
import com.intellij.codeInsight.hints.SettingsKey
import com.intellij.lang.Language
import com.intellij.openapi.editor.Editor
import com.intellij.openapi.vcs.history.VcsRevisionNumber
import com.intellij.psi.PsiElement
import com.intellij.psi.PsiFile
import java.util.Date
import javax.swing.JPanel

/**
 * InlayHintsProvider that renders a single end-of-line blame annotation for the
 * line currently under the caret.
 *
 * Format:  `  Author, Xd ago (abc1234)`
 *
 * The hint is rendered with the IDE's built-in inlay-hint style (muted/italic),
 * which adapts to the active theme automatically.
 *
 * Registration: `<codeInsight.inlayProvider language="" implementationClass="…"/>`
 */
class BlameInlayHintsProvider : InlayHintsProvider<NoSettings> {

    companion object {
        val KEY = SettingsKey<NoSettings>("git.extension.inline.blame")
    }

    override val key: SettingsKey<NoSettings> = KEY
    override val name: String = "Git blame"
    override val previewText: String = "  Author, 3d ago (abc1234)"

    override fun createSettings(): NoSettings = NoSettings()

    override fun isLanguageSupported(language: Language): Boolean = true

    override fun isApplicableToFile(file: PsiFile): Boolean {
        if (!BlameToggleState.isEnabled()) return false
        val vFile = file.virtualFile ?: return false
        return vFile.isInLocalFileSystem
    }

    override fun getCollectorFor(
        file: PsiFile,
        editor: Editor,
        settings: NoSettings,
        sink: InlayHintsSink,
    ): InlayHintsCollector = BlameCollector(file, editor)

    override fun createConfigurable(settings: NoSettings): ImmediateConfigurable =
        object : ImmediateConfigurable {
            override fun createComponent(listener: ImmediateConfigurable.ChangeListener) = JPanel()
        }

    // ------------------------------------------------------------------
    // Collector
    // ------------------------------------------------------------------

    private class BlameCollector(
        private val file: PsiFile,
        editor: Editor,
    ) : FactoryInlayHintsCollector(editor) {

        /** Guard: we only need to add one hint per pass (at the PsiFile root). */
        private var done = false

        override fun collect(element: PsiElement, editor: Editor, sink: InlayHintsSink): Boolean {
            if (done) return false
            // Only process the root; skip all descendant elements.
            if (element !is PsiFile) return true

            done = true

            val vFile = file.virtualFile ?: return false
            val project = file.project
            val service = BlameAnnotationService.getInstance(project)
            val annotation = service.getCachedAnnotation(vFile)

            if (annotation == null) {
                // Kick off a background load; force a fresh pass when ready.
                service.loadAnnotation(vFile) {
                    InlayHintsPassFactory.forceHintsUpdateOnNextPass(editor)
                }
                return false
            }

            val caretLine = editor.caretModel.currentCaret.logicalPosition.line
            val lineCount = editor.document.lineCount
            if (caretLine >= lineCount) return false

            // Null / VcsRevisionNumber.NULL means the line is uncommitted — show nothing.
            val revNumber = annotation.getLineRevisionNumber(caretLine)
            if (revNumber == null || revNumber == VcsRevisionNumber.NULL) return false

            val author = annotation.getAuthor(caretLine) ?: return false
            val date   = annotation.getLineDate(caretLine)
            val hash   = revNumber.asString().take(7)

            // Try to surface the commit subject via the revision list.
            val subject: String? = annotation.revisions
                ?.firstOrNull { it.revisionNumber == revNumber }
                ?.commitMessage
                ?.lineSequence()
                ?.firstOrNull { it.isNotBlank() }
                ?.trim()
                ?.take(72)

            val label = buildString {
                append("  ")
                append(author)
                if (date != null) {
                    append(", ")
                    append(formatRelativeDate(date))
                }
                if (subject != null) {
                    append(" • ")
                    append(subject)
                } else {
                    append(" (")
                    append(hash)
                    append(")")
                }
            }

            val presentation = factory.text(label)
            val lineEndOffset = editor.document.getLineEndOffset(caretLine)
            sink.addAfterLineEndElement(
                offset = lineEndOffset,
                relatesToPrecedingText = true,
                presentation = presentation,
            )

            return false
        }
    }
}

// ------------------------------------------------------------------
// Helpers
// ------------------------------------------------------------------

private fun formatRelativeDate(date: Date): String {
    val diff = System.currentTimeMillis() - date.time
    return when {
        diff < 60_000L               -> "just now"
        diff < 3_600_000L            -> "${diff / 60_000}m ago"
        diff < 86_400_000L           -> "${diff / 3_600_000}h ago"
        diff < 30L * 86_400_000L     -> "${diff / 86_400_000}d ago"
        diff < 365L * 86_400_000L    -> "${diff / (30L * 86_400_000L)}mo ago"
        else                         -> "${diff / (365L * 86_400_000L)}y ago"
    }
}
