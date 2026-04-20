/**
 * Relative time utility — T-008.
 *
 * No external dependencies. Thresholds:
 *   < 1 min  → "just now"
 *   < 1 hr   → "N minutes ago"
 *   < 24 hr  → "N hours ago"
 *   < 7 d    → "N days ago"
 *   < 30 d   → "N weeks ago"
 *   else     → "MMM D, YYYY"
 */

const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;
const MONTH = 30 * DAY;

const MONTH_NAMES = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
] as const;

/**
 * Convert a Unix timestamp (seconds) to a human-readable relative time string.
 *
 * @param unixSeconds - Author timestamp in Unix seconds (matches `BlameEntry.timestamp`).
 * @param nowSeconds  - Optional override for "now" in Unix seconds. Defaults to
 *                      `Math.floor(Date.now() / 1000)`. Useful in unit tests.
 */
export function relativeTime(unixSeconds: number, nowSeconds?: number): string {
  const now = nowSeconds ?? Math.floor(Date.now() / 1000);
  const delta = now - unixSeconds;

  if (delta < MINUTE) {
    return 'just now';
  }
  if (delta < HOUR) {
    const mins = Math.floor(delta / MINUTE);
    return `${mins} minute${mins === 1 ? '' : 's'} ago`;
  }
  if (delta < DAY) {
    const hrs = Math.floor(delta / HOUR);
    return `${hrs} hour${hrs === 1 ? '' : 's'} ago`;
  }
  if (delta < WEEK) {
    const days = Math.floor(delta / DAY);
    return `${days} day${days === 1 ? '' : 's'} ago`;
  }
  if (delta < MONTH) {
    const weeks = Math.floor(delta / WEEK);
    return `${weeks} week${weeks === 1 ? '' : 's'} ago`;
  }

  const date = new Date(unixSeconds * 1000);
  const month = MONTH_NAMES[date.getMonth()]!;
  const day = date.getDate();
  const year = date.getFullYear();
  return `${month} ${day}, ${year}`;
}

/**
 * Truncate a string to `maxLen` characters, appending `…` if cut.
 */
export function truncateSubject(s: string, maxLen: number): string {
  if (s.length <= maxLen) return s;
  return s.slice(0, maxLen - 1) + '…';
}
