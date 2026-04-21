package com.gitextension.jetbrains.blame

import com.intellij.openapi.application.ApplicationManager
import com.intellij.openapi.components.Service
import com.intellij.openapi.components.service
import com.intellij.openapi.project.Project
import com.intellij.openapi.vcs.annotate.FileAnnotation
import com.intellij.openapi.vfs.VirtualFile
import com.intellij.util.concurrency.AppExecutorUtil
import git4idea.annotate.GitAnnotationProvider
import java.util.concurrent.ConcurrentHashMap

/**
 * Project-level light service that owns a per-file [FileAnnotation] cache.
 *
 * Blame data is fetched once per file on a background thread (never on the EDT).
 * Callers get the cached result instantly; the first access triggers a load.
 */
@Service(Service.Level.PROJECT)
class BlameAnnotationService(private val project: Project) {

    /** Live annotations keyed by virtual file. */
    private val cache = ConcurrentHashMap<VirtualFile, FileAnnotation>()

    /** Set of files currently being loaded to avoid duplicate in-flight requests. */
    private val inFlight = ConcurrentHashMap.newKeySet<VirtualFile>()

    companion object {
        fun getInstance(project: Project): BlameAnnotationService = project.service()
    }

    // ------------------------------------------------------------------
    // Public API
    // ------------------------------------------------------------------

    /** Returns the cached [FileAnnotation] for [file], or `null` if not yet loaded. */
    fun getCachedAnnotation(file: VirtualFile): FileAnnotation? = cache[file]

    /**
     * Ensures blame data for [file] is loaded.
     *
     * - If a cached result exists, [onReady] is called immediately on the current thread.
     * - Otherwise a background task is submitted; [onReady] is invoked on the EDT once done.
     * - Duplicate concurrent requests for the same file are collapsed into one.
     */
    fun loadAnnotation(file: VirtualFile, onReady: () -> Unit) {
        if (cache.containsKey(file)) {
            onReady()
            return
        }

        if (!inFlight.add(file)) return   // load already in-flight

        AppExecutorUtil.getAppExecutorService().execute {
            try {
                val provider = GitAnnotationProvider(project)
                val annotation = provider.annotate(file)
                cache[file] = annotation
            } catch (_: Exception) {
                // File is not tracked by git or annotation failed — stay silent.
            } finally {
                inFlight.remove(file)
                ApplicationManager.getApplication().invokeLater(onReady)
            }
        }
    }

    /**
     * Removes and disposes the cached annotation for [file].
     * Call this when the file's git history changes (e.g. after a commit).
     */
    fun invalidate(file: VirtualFile) {
        cache.remove(file)?.dispose()
    }

    /** Clears the entire cache, disposing every [FileAnnotation]. */
    fun invalidateAll() {
        val snapshot = cache.entries.toList()
        cache.clear()
        snapshot.forEach { (_, annotation) -> annotation.dispose() }
    }
}
