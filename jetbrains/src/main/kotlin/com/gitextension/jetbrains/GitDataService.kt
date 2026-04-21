package com.gitextension.jetbrains

import com.intellij.openapi.diagnostic.Logger

// ─── Data models ─────────────────────────────────────────────────────────────

data class GitCommit(
    val sha: String,
    val author: String,
    val timestamp: Long,
    val subject: String,
    val parentShas: List<String>,
)

data class RefLabel(
    val name: String,
    val fullName: String,
    val type: String, // "branch" | "remoteBranch" | "tag"
    val isHead: Boolean,
)

data class Connection(
    val fromLane: Int,
    val toLane: Int,
    val color: String,
)

data class GraphRow(
    val sha: String,
    val shortSha: String,
    val author: String,
    val timestamp: Long,
    val subject: String,
    val refs: List<RefLabel>,
    val lane: Int,
    val color: String,
    val topEdges: List<Connection>,
    val bottomEdges: List<Connection>,
    val width: Int,
)

// ─── GitDataService ───────────────────────────────────────────────────────────

object GitDataService {

    private val LOG = Logger.getInstance(GitDataService::class.java)

    /**
     * %x1e is ASCII Record Separator (RS, U+001E). Git emits it literally,
     * Kotlin reads it as ''. Using RS avoids NUL/SOH encoding headaches.
     */
    private const val LOG_FORMAT = "%x1e%H%n%an%n%at%n%P%n%s"

    /** U+001E — the record separator emitted by the git format above. */
    private const val RS = ''

    private val LANE_COLORS = listOf(
        "#5af78e", "#57c7ff", "#ff6ac1", "#f3f99d", "#ff9f43",
        "#a29bfe", "#fd79a8", "#55efc4", "#ffeaa7", "#74b9ff",
    )

    // ── Git subprocess ────────────────────────────────────────────────────────

    private fun runGit(repoRoot: String, vararg args: String): String {
        return try {
            val cmd = mutableListOf("git", "-C", repoRoot) + args.toList()
            val proc = ProcessBuilder(cmd).redirectErrorStream(false).start()
            val output = proc.inputStream.bufferedReader(Charsets.UTF_8).readText()
            proc.waitFor()
            output
        } catch (e: Exception) {
            LOG.warn("git command failed: ${args.joinToString(" ")}", e)
            ""
        }
    }

    // ── Log ───────────────────────────────────────────────────────────────────

    fun getLog(repoRoot: String, maxCount: Int, skip: Int): List<GitCommit> {
        val output = runGit(
            repoRoot, "log",
            "--format=$LOG_FORMAT",
            "--all", "--topo-order",
            "--max-count=$maxCount",
            "--skip=$skip",
        )
        return parseRecords(output)
    }

    private fun parseRecords(stdout: String): List<GitCommit> {
        if (stdout.isBlank()) return emptyList()
        // Each record is prefixed by RS; split on RS and drop the leading empty entry
        return stdout.split(RS)
            .drop(1)
            .filter { it.isNotBlank() }
            .mapNotNull { record ->
                val lines = record.trimEnd().split('\n')
                if (lines.size < 5) return@mapNotNull null
                val sha = lines[0].trim().takeIf { it.isNotEmpty() } ?: return@mapNotNull null
                val author = lines[1].trim()
                val timestamp = lines[2].trim().toLongOrNull() ?: 0L
                val parentsStr = lines[3].trim()
                val subject = lines[4].trim()
                val parentShas = if (parentsStr.isEmpty()) emptyList()
                    else parentsStr.split(' ').filter { it.isNotEmpty() }
                GitCommit(sha, author, timestamp, subject, parentShas)
            }
    }

    // ── Refs ──────────────────────────────────────────────────────────────────

    fun getRefs(repoRoot: String): Map<String, List<RefLabel>> {
        val map = mutableMapOf<String, MutableList<RefLabel>>()
        val headBranch = runGit(repoRoot, "symbolic-ref", "--short", "HEAD").trim()
            .takeIf { it.isNotEmpty() }
        val output = runGit(
            repoRoot, "for-each-ref",
            "--format=%(objectname)\t%(*objectname)\t%(refname)\t%(refname:short)",
            "refs/heads", "refs/remotes", "refs/tags",
        )
        for (line in output.lines()) {
            if (line.isBlank()) continue
            val parts = line.split('\t')
            if (parts.size < 4) continue
            val sha = parts[0].trim().takeIf { it.isNotEmpty() } ?: continue
            val peeledSha = parts[1].trim()
            val fullName = parts[2].trim().takeIf { it.isNotEmpty() } ?: continue
            val shortName = parts[3].trim().takeIf { it.isNotEmpty() } ?: continue
            if (fullName.endsWith("/HEAD")) continue
            val effectiveSha = if (peeledSha.length == 40) peeledSha else sha
            val type = when {
                fullName.startsWith("refs/heads/") -> "branch"
                fullName.startsWith("refs/remotes/") -> "remoteBranch"
                fullName.startsWith("refs/tags/") -> "tag"
                else -> continue
            }
            val isHead = type == "branch" && shortName == headBranch
            map.getOrPut(effectiveSha) { mutableListOf() }
                .add(RefLabel(shortName, fullName, type, isHead))
        }
        return map
    }

    // ── Commit detail ─────────────────────────────────────────────────────────

    fun getCommitDetail(repoRoot: String, sha: String): String =
        runGit(repoRoot, "show", "--stat", "--patch", sha)

    // ── DAG layout (port of layout.ts) ────────────────────────────────────────

    @Suppress("NestedFunctionInLambda")
    fun computeLayout(
        commits: List<GitCommit>,
        refsMap: Map<String, List<RefLabel>>,
    ): List<GraphRow> {
        data class Slot(val expectedSha: String, val color: String)
        val openSlots = mutableListOf<Slot?>()
        var colorIdx = 0

        fun nextColor() = LANE_COLORS[colorIdx++ % LANE_COLORS.size]
        fun findFreeLane(): Int { val i = openSlots.indexOf(null); return if (i != -1) i else openSlots.size }
        fun ensureSlot(lane: Int) { while (openSlots.size <= lane) openSlots.add(null) }

        return commits.map { commit ->
            val sha = commit.sha
            val slotsAbove = openSlots.mapIndexedNotNull { i, s ->
                if (s != null) Triple(i, s.expectedSha, s.color) else null
            }
            val matching = slotsAbove.filter { (_, slotSha, _) -> slotSha == sha }
            val myLane: Int
            val myColor: String
            if (matching.isNotEmpty()) {
                myLane = matching[0].first
                myColor = matching[0].third
            } else {
                myLane = findFreeLane()
                myColor = nextColor()
            }
            for ((lane, _, _) in matching) { if (lane < openSlots.size) openSlots[lane] = null }

            val topEdges = slotsAbove.map { (lane, slotSha, color) ->
                Connection(lane, if (slotSha == sha) myLane else lane, color)
            }
            val parentLines = mutableListOf<Connection>()
            for ((i, parentSha) in commit.parentShas.withIndex()) {
                val ei = openSlots.indexOfFirst { it != null && it.expectedSha == parentSha }
                when {
                    ei != -1 -> parentLines.add(Connection(myLane, ei, openSlots[ei]!!.color))
                    i == 0 -> {
                        ensureSlot(myLane); openSlots[myLane] = Slot(parentSha, myColor)
                        parentLines.add(Connection(myLane, myLane, myColor))
                    }
                    else -> {
                        val nl = findFreeLane(); val nc = nextColor()
                        ensureSlot(nl); openSlots[nl] = Slot(parentSha, nc)
                        parentLines.add(Connection(myLane, nl, nc))
                    }
                }
            }
            val bottomEdges = parentLines.toMutableList()
            for ((lane, slotSha, color) in slotsAbove) {
                if (lane == myLane || slotSha == sha) continue
                bottomEdges.add(Connection(lane, lane, color))
            }
            val allLanes = buildList {
                add(myLane)
                topEdges.forEach { add(it.fromLane); add(it.toLane) }
                bottomEdges.forEach { add(it.fromLane); add(it.toLane) }
            }
            GraphRow(
                sha = sha, shortSha = sha.take(7),
                author = commit.author, timestamp = commit.timestamp, subject = commit.subject,
                refs = refsMap[sha] ?: emptyList(),
                lane = myLane, color = myColor,
                topEdges = topEdges, bottomEdges = bottomEdges,
                width = if (allLanes.isEmpty()) 1 else allLanes.max() + 1,
            )
        }
    }

    // ── JSON serialization ────────────────────────────────────────────────────

    fun rowsToJson(rows: List<GraphRow>): String = buildString {
        append('[')
        rows.forEachIndexed { i, r -> if (i > 0) append(','); append(rowToJson(r)) }
        append(']')
    }

    private fun rowToJson(r: GraphRow) = buildString {
        append("{\"sha\":"); append(jstr(r.sha))
        append(",\"shortSha\":"); append(jstr(r.shortSha))
        append(",\"author\":"); append(jstr(r.author))
        append(",\"timestamp\":"); append(r.timestamp)
        append(",\"subject\":"); append(jstr(r.subject))
        append(",\"refs\":"); append(refsJson(r.refs))
        append(",\"lane\":"); append(r.lane)
        append(",\"color\":"); append(jstr(r.color))
        append(",\"topEdges\":"); append(edgesJson(r.topEdges))
        append(",\"bottomEdges\":"); append(edgesJson(r.bottomEdges))
        append(",\"width\":"); append(r.width)
        append('}')
    }

    private fun refsJson(refs: List<RefLabel>) = buildString {
        append('[')
        refs.forEachIndexed { i, ref ->
            if (i > 0) append(',')
            append("{\"name\":"); append(jstr(ref.name))
            append(",\"fullName\":"); append(jstr(ref.fullName))
            append(",\"type\":"); append(jstr(ref.type))
            append(",\"isHead\":"); append(ref.isHead); append('}')
        }
        append(']')
    }

    private fun edgesJson(edges: List<Connection>) = buildString {
        append('[')
        edges.forEachIndexed { i, e ->
            if (i > 0) append(',')
            append("{\"fromLane\":"); append(e.fromLane)
            append(",\"toLane\":"); append(e.toLane)
            append(",\"color\":"); append(jstr(e.color)); append('}')
        }
        append(']')
    }

    /** JSON-encode a string value, escaping control characters. */
    fun jstr(s: String): String {
        val sb = StringBuilder("\"")
        for (ch in s) {
            when (ch) {
                '"'  -> sb.append("\\\"")
                '\\' -> sb.append("\\\\")
                '\n' -> sb.append("\\n")
                '\r' -> sb.append("\\r")
                '\t' -> sb.append("\\t")
                else -> if (ch.code < 0x20) sb.append("\\u${ch.code.toString(16).padStart(4, '0')}")
                        else sb.append(ch)
            }
        }
        sb.append('"')
        return sb.toString()
    }
}
