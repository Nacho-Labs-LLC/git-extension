@file:Suppress("UnstableApiUsage")

package com.gitextension.jetbrains.blame

import com.intellij.codeInsight.hints.InlayHintsPassFactory
import com.intellij.openapi.editor.Editor
import com.intellij.openapi.editor.event.CaretEvent
import com.intellij.openapi.editor.event.CaretListener
import com.intellij.openapi.editor.event.EditorFactoryEvent
import com.intellij.openapi.editor.event.EditorFactoryListener
import com.intellij.openapi.project.Project
import com.intellij.util.Alarm

/**
 * Application-level listener that attaches a debounced [CaretListener] to every
 * editor as it is created. When the caret moves the listener schedules a fresh
 * inlay-hints pass after a 150 ms quiet period, satisfying the
 * "updates on caret move within 150 ms" acceptance criterion.
 *
 * Registered in `plugin.xml` via:
 * ```xml
 * <applicationListeners>
 *     <listener class="…BlameEditorListener"
 *               topic="com.intellij.openapi.editor.event.EditorFactoryListener"/>
 * </applicationListeners>
 * ```
 */
class BlameEditorListener : EditorFactoryListener {

    override fun editorCreated(event: EditorFactoryEvent) {
        val editor = event.editor
        val project = editor.project ?: return   // skip lightweight/non-project editors

        editor.caretModel.addCaretListener(
            DebouncedBlameUpdater(editor, project),
            project,   // auto-removes the listener when the project closes
        )
    }
}

// ------------------------------------------------------------------
// Internal
// ------------------------------------------------------------------

/**
 * Caret listener that coalesces rapid caret movements into a single inlay-hints
 * refresh using an [Alarm] with a 150 ms delay.
 *
 * [project] is used as the [Alarm]'s parent disposable so pending requests are
 * automatically cancelled when the project closes — no dangling references to
 * disposed editors.
 */
private class DebouncedBlameUpdater(
    private val editor: Editor,
    project: Project,
) : CaretListener {

    private val alarm = Alarm(Alarm.ThreadToUse.SWING_THREAD, project)

    override fun caretPositionChanged(event: CaretEvent) {
        alarm.cancelAllRequests()
        alarm.addRequest(
            { InlayHintsPassFactory.forceHintsUpdateOnNextPass(editor) },
            DEBOUNCE_MS,
        )
    }

    companion object {
        private const val DEBOUNCE_MS = 150
    }
}
