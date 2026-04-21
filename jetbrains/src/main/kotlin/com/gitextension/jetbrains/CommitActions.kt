package com.gitextension.jetbrains

import com.intellij.openapi.application.ApplicationManager
import com.intellij.openapi.diagnostic.Logger
import com.intellij.openapi.project.Project
import com.intellij.openapi.ui.InputDialog
import com.intellij.openapi.ui.MessageType
import com.intellij.openapi.ui.popup.Balloon
import com.intellij.openapi.ui.popup.JBPopupFactory
import com.intellij.openapi.wm.WindowManager
import git4idea.commands.Git
import git4idea.commands.GitCommand
import git4idea.commands.GitLineHandler
import git4idea.repo.GitRepository
import git4idea.repo.GitRepositoryManager
import javax.swing.event.HyperlinkEvent

/**
 * Executes git actions dispatched from the commit-graph context menu.
 *
 * All methods are called from a background thread; UI interactions use
 * [ApplicationManager.getApplication().invokeLater].
 */
object CommitActions {

    private val LOG = Logger.getInstance(CommitActions::class.java)

    fun execute(project: Project, repoRoot: String, action: String, sha: String) {
        val repo = findRepo(project, repoRoot) ?: run {
            LOG.warn("No repository found for $repoRoot")
            return
        }
        when (action) {
            "checkout"    -> checkout(project, repo, sha)
            "cherryPick"  -> cherryPick(project, repo, sha)
            "revert"      -> revert(project, repo, sha)
            "reset_soft"  -> reset(project, repo, sha, "soft")
            "reset_mixed" -> reset(project, repo, sha, "mixed")
            "reset_hard"  -> resetHard(project, repo, sha)
            "createBranch"-> createBranch(project, repo, sha)
            "createTag"   -> createTag(project, repo, sha)
            else          -> LOG.warn("Unknown git action: $action")
        }
    }

    // ── Actions ───────────────────────────────────────────────────────────────

    private fun checkout(project: Project, repo: GitRepository, sha: String) {
        val h = GitLineHandler(project, repo.root, GitCommand.CHECKOUT)
        h.addParameters("--detach", sha)
        runAndNotify(project, h, "Checked out $sha")
    }

    private fun cherryPick(project: Project, repo: GitRepository, sha: String) {
        val h = GitLineHandler(project, repo.root, GitCommand.CHERRY_PICK)
        h.addParameters(sha)
        runAndNotify(project, h, "Cherry-picked $sha")
    }

    private fun revert(project: Project, repo: GitRepository, sha: String) {
        val h = GitLineHandler(project, repo.root, GitCommand.REVERT)
        h.addParameters("--no-commit", sha)
        runAndNotify(project, h, "Reverted $sha — staged, not committed")
    }

    private fun reset(project: Project, repo: GitRepository, sha: String, mode: String) {
        val h = GitLineHandler(project, repo.root, GitCommand.RESET)
        h.addParameters("--$mode", sha)
        runAndNotify(project, h, "Reset ($mode) to $sha")
    }

    private fun resetHard(project: Project, repo: GitRepository, sha: String) {
        // Hard reset is destructive — confirm first
        ApplicationManager.getApplication().invokeLater {
            val confirmed = com.intellij.openapi.ui.Messages.showYesNoDialog(
                project,
                "Hard reset to $sha will discard all uncommitted changes. Continue?",
                "Hard Reset",
                com.intellij.openapi.ui.Messages.getWarningIcon(),
            ) == com.intellij.openapi.ui.Messages.YES
            if (confirmed) {
                ApplicationManager.getApplication().executeOnPooledThread {
                    reset(project, repo, sha, "hard")
                }
            }
        }
    }

    private fun createBranch(project: Project, repo: GitRepository, sha: String) {
        ApplicationManager.getApplication().invokeLater {
            val dialog = InputDialog(
                project,
                "Branch name:",
                "Create Branch at $sha",
                null,
                "",
                com.intellij.openapi.ui.InputValidator { name -> name.isNotBlank() },
            )
            if (dialog.showAndGet()) {
                val name = dialog.inputString?.trim() ?: return@invokeLater
                ApplicationManager.getApplication().executeOnPooledThread {
                    val h = GitLineHandler(project, repo.root, GitCommand.CHECKOUT)
                    h.addParameters("-b", name, sha)
                    runAndNotify(project, h, "Branch '$name' created at $sha")
                }
            }
        }
    }

    private fun createTag(project: Project, repo: GitRepository, sha: String) {
        ApplicationManager.getApplication().invokeLater {
            val dialog = InputDialog(
                project,
                "Tag name:",
                "Create Tag at $sha",
                null,
                "",
                com.intellij.openapi.ui.InputValidator { name -> name.isNotBlank() },
            )
            if (dialog.showAndGet()) {
                val name = dialog.inputString?.trim() ?: return@invokeLater
                ApplicationManager.getApplication().executeOnPooledThread {
                    val h = GitLineHandler(project, repo.root, GitCommand.TAG)
                    h.addParameters(name, sha)
                    runAndNotify(project, h, "Tag '$name' created at $sha")
                }
            }
        }
    }

    // ── Helpers ───────────────────────────────────────────────────────────────

    private fun runAndNotify(project: Project, handler: GitLineHandler, successMsg: String) {
        val result = Git.getInstance(project).runCommand(handler)
        ApplicationManager.getApplication().invokeLater {
            if (result.success()) {
                showBalloon(project, successMsg, MessageType.INFO)
            } else {
                val err = result.errorOutputAsJoinedString
                showBalloon(project, "Git error: $err", MessageType.ERROR)
                LOG.warn("Git action failed: $err")
            }
        }
    }

    private fun showBalloon(project: Project, message: String, type: MessageType) {
        val frame = WindowManager.getInstance().getIdeFrame(project)?.component ?: return
        JBPopupFactory.getInstance()
            .createHtmlTextBalloonBuilder(message, type) { _: HyperlinkEvent -> }
            .setFadeoutTime(4000)
            .createBalloon()
            .showInCenterOf(frame)
    }

    private fun findRepo(project: Project, repoRoot: String): GitRepository? {
        val mgr = GitRepositoryManager.getInstance(project)
        return mgr.repositories.firstOrNull { it.root.path == repoRoot }
            ?: mgr.repositories.firstOrNull()
    }
}
