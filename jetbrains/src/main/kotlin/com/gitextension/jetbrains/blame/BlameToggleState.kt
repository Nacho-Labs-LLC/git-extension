package com.gitextension.jetbrains.blame

import com.intellij.ide.util.PropertiesComponent

/**
 * Persists the enabled/disabled state of inline blame globally (all projects).
 * Uses [PropertiesComponent] so the setting survives IDE restarts.
 */
object BlameToggleState {

    private const val KEY = "git.extension.inline.blame.enabled"

    fun isEnabled(): Boolean = PropertiesComponent.getInstance().getBoolean(KEY, true)

    fun setEnabled(value: Boolean) {
        PropertiesComponent.getInstance().setValue(KEY, value, true)
    }
}
