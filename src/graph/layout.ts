import type { Commit } from '../git/log';
import type { RefLabel } from './refs';

// ─── Public types ────────────────────────────────────────────────────────────

export interface Connection {
  fromLane: number;
  toLane: number;
  color: string;
}

/**
 * One row in the commit graph — consumed by the webview renderer.
 */
export interface GraphRow {
  sha: string;
  shortSha: string;
  author: string;
  timestamp: number;
  subject: string;
  refs: RefLabel[];
  lane: number;
  color: string;
  /**
   * Line segments for the **top half** of this row (from the row's top edge
   * to the commit node in the middle).  Each segment draws a line from
   * `fromLane` at y=0 to `toLane` at y=ROW_HEIGHT/2.
   */
  topEdges: Connection[];
  /**
   * Line segments for the **bottom half** of this row (from the commit node
   * to the row's bottom edge).  Each segment draws a line from `fromLane` at
   * y=ROW_HEIGHT/2 to `toLane` at y=ROW_HEIGHT.
   */
  bottomEdges: Connection[];
  /** Number of lanes active in this row — determines the SVG column width. */
  width: number;
}

// ─── Internals ────────────────────────────────────────────────────────────────

const LANE_COLORS: readonly string[] = [
  '#5af78e', // green
  '#57c7ff', // blue
  '#ff6ac1', // pink
  '#f3f99d', // yellow
  '#ff9f43', // orange
  '#a29bfe', // purple
  '#fd79a8', // rose
  '#55efc4', // teal
  '#ffeaa7', // light yellow
  '#74b9ff', // sky blue
];

interface Slot {
  expectedSha: string;
  color: string;
}

// ─── Algorithm ────────────────────────────────────────────────────────────────

/**
 * Greedy lane-packing layout for a commit DAG.
 *
 * Commits must be in topological order, newest first — exactly the order
 * returned by `git log --all --topo-order`.
 *
 * Each commit is assigned the lowest available lane (column).  A lane is
 * "available" when its tracked branch has been encountered (the commit it
 * was waiting for has been processed) and no new branch needs it.  The first
 * parent always continues in the same lane (keeping the main branch vertical);
 * additional parents open new lanes (branches fork downward).
 */
export function computeLayout(
  commits: Commit[],
  refsMap: Map<string, RefLabel[]>,
): GraphRow[] {
  const rows: GraphRow[] = [];

  // openSlots[i] — which commit SHA is expected next in lane i.
  // null means the lane is free.
  const openSlots: (Slot | null)[] = [];
  let colorIdx = 0;

  function nextColor(): string {
    return LANE_COLORS[colorIdx++ % LANE_COLORS.length] as string;
  }

  /** Return the index of the first null (free) slot, or append one. */
  function findFreeLane(): number {
    const idx = openSlots.indexOf(null);
    return idx !== -1 ? idx : openSlots.length;
  }

  for (const commit of commits) {
    const { sha, parentShas } = commit;

    // ── Snapshot active slots (for drawing the top half of this row) ──────────
    const slotsAbove: { lane: number; sha: string; color: string }[] = [];
    for (let i = 0; i < openSlots.length; i++) {
      const s = openSlots[i];
      if (s !== null) slotsAbove.push({ lane: i, sha: s.expectedSha, color: s.color });
    }

    // ── Assign a lane to this commit ──────────────────────────────────────────
    const matchingSlots = slotsAbove.filter(s => s.sha === sha);

    let myLane: number;
    let myColor: string;

    if (matchingSlots.length > 0) {
      // One or more lanes were already tracking this commit — take the first.
      myLane = matchingSlots[0].lane;
      myColor = matchingSlots[0].color;
    } else {
      // Not yet tracked (branch tip, or first commit in the log) — new lane.
      myLane = findFreeLane();
      myColor = nextColor();
    }

    // Free every slot that was waiting for this commit.
    for (const { lane } of matchingSlots) {
      openSlots[lane] = null;
    }

    // ── Top edges ─────────────────────────────────────────────────────────────
    // Pass-through: slot.lane → slot.lane (straight vertical)
    // Converge:     slot.lane → myLane   (diagonal/curve into the commit node)
    const topEdges: Connection[] = slotsAbove.map(s => ({
      fromLane: s.lane,
      toLane: s.sha === sha ? myLane : s.lane,
      color: s.color,
    }));

    // ── Bottom edges ──────────────────────────────────────────────────────────
    const parentLines: Connection[] = [];

    for (let i = 0; i < parentShas.length; i++) {
      const parentSha = parentShas[i];

      // Is this parent SHA already tracked by another open slot?
      const existingIdx = openSlots.findIndex(
        s => s !== null && s.expectedSha === parentSha,
      );

      if (existingIdx !== -1) {
        // Two branches converge at this parent — draw a merge line without
        // opening a new slot (it's already tracked).
        parentLines.push({
          fromLane: myLane,
          toLane: existingIdx,
          color: openSlots[existingIdx]!.color,
        });
      } else if (i === 0) {
        // First parent: continue straight down in myLane.
        openSlots[myLane] = { expectedSha: parentSha, color: myColor };
        parentLines.push({ fromLane: myLane, toLane: myLane, color: myColor });
      } else {
        // Additional parent: open a new lane (branch fork).
        const newLane = findFreeLane();
        const newColor = nextColor();
        openSlots[newLane] = { expectedSha: parentSha, color: newColor };
        parentLines.push({ fromLane: myLane, toLane: newLane, color: newColor });
      }
    }

    // Pass-through lines for slots that existed before this commit and aren't
    // myLane or a converging slot (those were cleared above).
    const bottomEdges: Connection[] = [...parentLines];

    for (const s of slotsAbove) {
      if (s.lane === myLane) continue; // myLane is handled by parentLines
      if (s.sha === sha) continue; // converging slots are now freed — no pass-through
      bottomEdges.push({ fromLane: s.lane, toLane: s.lane, color: s.color });
    }

    // ── Width ─────────────────────────────────────────────────────────────────
    const allLaneNums = [
      myLane,
      ...topEdges.flatMap(e => [e.fromLane, e.toLane]),
      ...bottomEdges.flatMap(e => [e.fromLane, e.toLane]),
    ];
    const width = allLaneNums.length > 0 ? Math.max(...allLaneNums) + 1 : 1;

    rows.push({
      sha,
      shortSha: sha.slice(0, 7),
      author: commit.author,
      timestamp: commit.timestamp,
      subject: commit.subject,
      refs: refsMap.get(sha) ?? [],
      lane: myLane,
      color: myColor,
      topEdges,
      bottomEdges,
      width,
    });
  }

  return rows;
}
