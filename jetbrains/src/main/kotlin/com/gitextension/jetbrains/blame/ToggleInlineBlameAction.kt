@file:Suppress("UnstableApiUsage")

package com.gitextension.jetbrains.blame

import com.intellij.codeInsight.hints.InlayHintsPassFactory
import com.intellij.openapi.actionSystem.ActionUpdateThread
import com.intellij.openapi.actionSystem.AnActionEvent
import com.intellij.openapi.actionSystem.ToggleAction
import com.intellij.openapi.editor.EditorFactory

/**
 * IDE action that enables or disables the inline blame annotation.
 *
 * State is persisted via [BlameToggleState] (survives IDE restarts).
 *
 * Registered in `plugin.xml`:
 * ```xml
 * <action id="GitExtension.ToggleInlineBlame"
 *         class="…ToggleInlineBlameAction"
 *         text="Toggle Inline Blame"
 *         description="Show/hide inline git blame on the current line">
 *     <keyboard-shortcut keymap="$default" first-keystroke="control shift B"/>
 * </action>
 * ```
 */
class ToggleInlineBlameAction : ToggleAction() {

    override fun isSelected(e: AnActionEvent): Boolean = BlameToggleState.isEnabled()

    override fun setSelected(e: AnActionEvent, state: Boolean) {
        BlameToggleState.setEnabled(state)

        if (!state) {
            // When disabling, evict all cached annotations to free memory.
            val project = e.project ?: return
            BlameAnnotationService.getInstance(project).invalidateAll()
        }

        // Refresh every open editor so the change takes effect immediately.
        EditorFactory.getInstance().allEditors.forEach { editor ->
            InlayHintsPassFactory.forceHintsUpdateOnNextPass(editor)
        }
    }

    /** Read action state on a background thread — never blocks the EDT. */
    override fun getActionUpdateThread(): ActionUpdateThread = ActionUpdateThread.BGT
}
