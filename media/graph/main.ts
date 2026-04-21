// Webview frontend for the Commit Graph panel.
// Bundled by esbuild into media/graph/main.js — runs inside the VS Code webview.
// NO imports from extension code — types are redeclared here to keep the bundle self-contained.

// ─── VS Code API ──────────────────────────────────────────────────────────────

declare function acquireVsCodeApi(): {
  postMessage(msg: unknown): void;
  getState<T>(): T | undefined;
  setState<T>(state: T): void;
};

const vscode = acquireVsCodeApi();

// ─── Shared types (duplicated from src/graph/layout.ts + src/graph/refs.ts) ──

interface Connection { fromLane: number; toLane: number; color: string }
type RefType = 'branch' | 'remoteBranch' | 'tag';
interface RefLabel { name: string; fullName: string; type: RefType; isHead: boolean }
interface GraphRow {
  sha: string; shortSha: string; author: string; timestamp: number; subject: string;
  refs: RefLabel[]; lane: number; color: string;
  topEdges: Connection[]; bottomEdges: Connection[]; width: number;
}

type SearchType = 'message' | 'author' | 'sha' | 'file';

type InboundMsg =
  | { type: 'init'; rows: GraphRow[]; repoName: string; hasMore: boolean }
  | { type: 'append'; rows: GraphRow[]; hasMore: boolean }
  | { type: 'commitDetail'; sha: string; detail: string }
  | { type: 'searchResult'; matchedShas: string[] | null }
  | { type: 'squashStart' }
  | { type: 'squashDone' }
  | { type: 'squashCancelled' }
  | { type: 'squashError'; message: string };

// ─── Constants ────────────────────────────────────────────────────────────────

const ROW_H = 28;
const COL_W = 20;
const NODE_R = 4.5;
const STROKE_W = 1.5;
const BUFFER_ROWS = 40; // extra rows rendered above + below the viewport

// ─── State ────────────────────────────────────────────────────────────────────

let rows: GraphRow[] = [];
let hasMore = false;
let isLoading = false;

// Single-selection (detail pane)
let selectedSha: string | null = null;

// Multi-selection for squash (display order = newest first, same as rows[])
let multiSelectedShas: string[] = [];
/** The SHA clicked most recently without shift (anchor for range-select). */
let anchorSha: string | null = null;

// Squash UI state
let squashInProgress = false;

// Virtual scroll
let visibleStart = 0;
let visibleEnd = 0;

// Search
/** null = no active search; Set = active search (may be empty = 0 results). */
let searchMatchedShas: Set<string> | null = null;
let searchDebounceTimer: ReturnType<typeof setTimeout> | undefined;

// ─── DOM refs ─────────────────────────────────────────────────────────────────

let graphPane: HTMLElement;
let scrollContainer: HTMLElement;
let commitTable: HTMLTableElement;
let tbodyEl: HTMLTableSectionElement;
let detailPane: HTMLElement;
let repoNameEl: HTMLElement;
let commitCountEl: HTMLElement;
let loadMoreRow: HTMLTableRowElement;
let loadMoreBtn: HTMLButtonElement;
let resizeHandle: HTMLElement;
let squashBar: HTMLElement;
let squashBarLabel: HTMLElement;
let squashBarBtn: HTMLButtonElement;

// Context menu
let contextMenu: HTMLElement | null = null;

// Search UI
let searchInput: HTMLInputElement;
let searchTypeSelect: HTMLSelectElement;
let searchClearBtn: HTMLButtonElement;
let noResultsEl: HTMLElement;

// ─── Entry point ──────────────────────────────────────────────────────────────

window.addEventListener('message', (event: MessageEvent<InboundMsg>) => {
  const msg = event.data;
  switch (msg.type) {
    case 'init':
      handleInit(msg);
      break;
    case 'append':
      handleAppend(msg);
      break;
    case 'commitDetail':
      handleCommitDetail(msg);
      break;
    case 'searchResult':
      handleSearchResult(msg);
      break;
    case 'squashStart':
      handleSquashStart();
      break;
    case 'squashDone':
      handleSquashDone();
      break;
    case 'squashCancelled':
      handleSquashCancelled();
      break;
    case 'squashError':
      handleSquashError(msg.message);
      break;
  }
});

document.addEventListener('DOMContentLoaded', () => {
  buildShell();
  vscode.postMessage({ type: 'ready' });
});

// ─── Message handlers ─────────────────────────────────────────────────────────

function handleInit(msg: { rows: GraphRow[]; repoName: string; hasMore: boolean }): void {
  rows = msg.rows;
  hasMore = msg.hasMore;
  isLoading = false;

  // Clear selection state on refresh
  multiSelectedShas = [];
  anchorSha = null;
  selectedSha = null;

  repoNameEl.textContent = msg.repoName;
  updateCountLabel();
  renderAll();
  syncSquashBar();
  syncLoadMoreRow();
}

function handleAppend(msg: { rows: GraphRow[]; hasMore: boolean }): void {
  rows.push(...msg.rows);
  hasMore = msg.hasMore;
  isLoading = false;

  updateCountLabel();
  syncLoadMoreRow();

  // Re-render to include newly appended rows (virtual scroll will handle it)
  renderVisible();
}

function handleCommitDetail(msg: { sha: string; detail: string }): void {
  const row = rows.find(r => r.sha === msg.sha);
  renderDetailContent(msg.sha, row, msg.detail);
}

function handleSearchResult(msg: { matchedShas: string[] | null }): void {
  applySearchHighlight(
    msg.matchedShas === null ? null : new Set(msg.matchedShas),
  );
}

// ─── Search ───────────────────────────────────────────────────────────────────

function dispatchSearch(query: string, searchType: SearchType): void {
  if (searchType === 'sha') {
    const lower = query.toLowerCase();
    const matched = new Set(
      rows
        .filter(r => r.sha.toLowerCase().startsWith(lower))
        .map(r => r.sha),
    );
    applySearchHighlight(matched);
  } else {
    vscode.postMessage({ type: 'search', query, searchType });
  }
}

function dispatchClearSearch(): void {
  applySearchHighlight(null);
  vscode.postMessage({ type: 'clearSearch' });
}

function applySearchHighlight(matched: Set<string> | null): void {
  searchMatchedShas = matched;

  noResultsEl.style.display = (matched !== null && matched.size === 0) ? '' : 'none';

  visibleStart = 0;
  visibleEnd = 0;
  renderVisible();
}

// ─── Squash handlers ──────────────────────────────────────────────────────────

function handleSquashStart(): void {
  squashInProgress = true;
  if (squashBarBtn) {
    squashBarBtn.disabled = true;
    squashBarBtn.textContent = 'Squashing…';
  }
}

function handleSquashDone(): void {
  squashInProgress = false;
  multiSelectedShas = [];
  anchorSha = null;
  syncSquashBar();
  refreshRowHighlights();
}

function handleSquashCancelled(): void {
  squashInProgress = false;
  if (squashBarBtn) {
    squashBarBtn.disabled = false;
    squashBarBtn.textContent = `Squash ${multiSelectedShas.length} commits`;
  }
}

function handleSquashError(message: string): void {
  squashInProgress = false;
  if (squashBarBtn) {
    squashBarBtn.disabled = false;
    squashBarBtn.textContent = `Squash ${multiSelectedShas.length} commits`;
  }
  if (squashBarLabel) {
    squashBarLabel.textContent = `⚠ ${message}`;
    squashBarLabel.classList.add('squash-bar-error');
    setTimeout(() => {
      squashBarLabel.classList.remove('squash-bar-error');
      syncSquashBarLabel();
    }, 5000);
  }
}

// ─── Shell construction ───────────────────────────────────────────────────────

function buildShell(): void {
  const app = document.getElementById('app')!;
  app.innerHTML = '';

  // Header
  const header = el('div', 'graph-header');
  header.id = 'graph-header';
  repoNameEl = el('span', '');
  repoNameEl.id = 'repo-name';
  commitCountEl = el('span', '');
  commitCountEl.id = 'commit-count';

  // Search bar
  const searchContainer = el('div', 'search-container');

  searchTypeSelect = document.createElement('select');
  searchTypeSelect.id = 'search-type';
  searchTypeSelect.title = 'Search type';
  (['message', 'author', 'sha', 'file'] as SearchType[]).forEach(type => {
    const opt = document.createElement('option');
    opt.value = type;
    opt.textContent = type.charAt(0).toUpperCase() + type.slice(1);
    searchTypeSelect.appendChild(opt);
  });

  searchInput = document.createElement('input');
  searchInput.type = 'text';
  searchInput.id = 'search-input';
  searchInput.className = 'search-input';
  searchInput.placeholder = 'Search commits…';
  searchInput.setAttribute('autocomplete', 'off');
  searchInput.setAttribute('spellcheck', 'false');

  searchClearBtn = document.createElement('button');
  searchClearBtn.id = 'search-clear-btn';
  searchClearBtn.className = 'search-clear-btn';
  searchClearBtn.textContent = '×';
  searchClearBtn.title = 'Clear search';
  searchClearBtn.style.display = 'none';

  searchContainer.append(searchTypeSelect, searchInput, searchClearBtn);
  header.append(repoNameEl, commitCountEl, searchContainer);
  app.appendChild(header);

  // Squash bar (hidden by default, shown when multi-select is active)
  squashBar = el('div', '');
  squashBar.id = 'squash-bar';
  squashBar.style.display = 'none';

  squashBarLabel = el('span', '');
  squashBarLabel.id = 'squash-bar-label';

  squashBarBtn = el('button', '');
  squashBarBtn.id = 'squash-bar-btn';
  squashBarBtn.addEventListener('click', onSquashClick);

  const squashCancelBtn = el('button', '');
  squashCancelBtn.id = 'squash-cancel-btn';
  squashCancelBtn.textContent = 'Clear selection';
  squashCancelBtn.addEventListener('click', clearMultiSelect);

  squashBar.append(squashBarLabel, squashBarBtn, squashCancelBtn);
  app.appendChild(squashBar);

  // Body
  const body = el('div', '');
  body.id = 'graph-body';

  // Graph pane
  graphPane = el('div', '');
  graphPane.id = 'graph-pane';

  scrollContainer = el('div', '');
  scrollContainer.id = 'graph-scroll-container';

  commitTable = document.createElement('table');
  commitTable.id = 'commit-table';

  const colgroup = document.createElement('colgroup');
  ['col-graph', 'col-refs', 'col-subject', 'col-sha', 'col-author', 'col-date'].forEach(cls => {
    const c = document.createElement('col');
    c.className = cls;
    colgroup.appendChild(c);
  });
  commitTable.appendChild(colgroup);

  tbodyEl = document.createElement('tbody');
  commitTable.appendChild(tbodyEl);

  loadMoreRow = document.createElement('tr');
  loadMoreRow.id = 'load-more-row';
  loadMoreRow.style.display = 'none';
  const loadMoreTd = document.createElement('td');
  loadMoreTd.colSpan = 6;
  loadMoreBtn = document.createElement('button');
  loadMoreBtn.id = 'load-more-btn';
  loadMoreBtn.textContent = 'Load more commits…';
  loadMoreBtn.addEventListener('click', loadMore);
  loadMoreTd.appendChild(loadMoreBtn);
  loadMoreRow.appendChild(loadMoreTd);
  commitTable.appendChild(loadMoreRow);

  scrollContainer.appendChild(commitTable);
  graphPane.appendChild(scrollContainer);

  // "No results" overlay shown when search has 0 matches
  noResultsEl = el('div', '');
  noResultsEl.id = 'no-results';
  noResultsEl.textContent = 'No commits match your search.';
  noResultsEl.style.display = 'none';
  graphPane.appendChild(noResultsEl);

  // ── Search event listeners ────────────────────────────────────────────────

  searchInput.addEventListener('input', () => {
    const query = searchInput.value.trim();
    searchClearBtn.style.display = query ? '' : 'none';

    clearTimeout(searchDebounceTimer);
    if (!query) {
      dispatchClearSearch();
      return;
    }

    searchDebounceTimer = setTimeout(() => {
      dispatchSearch(query, searchTypeSelect.value as SearchType);
    }, 300);
  });

  searchClearBtn.addEventListener('click', () => {
    searchInput.value = '';
    searchClearBtn.style.display = 'none';
    clearTimeout(searchDebounceTimer);
    dispatchClearSearch();
  });

  // Re-run the current search when the type selector changes
  searchTypeSelect.addEventListener('change', () => {
    const query = searchInput.value.trim();
    if (!query) return;
    clearTimeout(searchDebounceTimer);
    dispatchSearch(query, searchTypeSelect.value as SearchType);
  });

  // Resize handle
  resizeHandle = el('div', '');
  resizeHandle.id = 'resize-handle';
  setupResizeHandle();

  // Detail pane
  detailPane = el('div', '');
  detailPane.id = 'detail-pane';

  body.append(graphPane, resizeHandle, detailPane);
  app.appendChild(body);

  // Global listeners
  graphPane.addEventListener('scroll', onScroll, { passive: true });
  document.addEventListener('click', dismissContextMenu);
  document.addEventListener('keydown', onKeyDown);
}

// ─── Virtual scrolling ────────────────────────────────────────────────────────

function renderAll(): void {
  // Position virtual scroll container to match total rows
  scrollContainer.style.height = `${rows.length * ROW_H + 32}px`; // +32 for load-more row
  visibleStart = 0;
  visibleEnd = 0;
  renderVisible();
}

function renderVisible(): void {
  if (rows.length === 0) return;

  const scrollTop = graphPane.scrollTop;
  const viewportH = graphPane.clientHeight;

  const rawStart = Math.floor(scrollTop / ROW_H);
  const rawEnd = Math.ceil((scrollTop + viewportH) / ROW_H);

  const start = Math.max(0, rawStart - BUFFER_ROWS);
  const end = Math.min(rows.length, rawEnd + BUFFER_ROWS);

  if (start === visibleStart && end === visibleEnd) return;

  visibleStart = start;
  visibleEnd = end;

  // Clear and re-render visible range
  const frag = document.createDocumentFragment();

  // Spacer row at the top
  const topSpacer = document.createElement('tr');
  topSpacer.style.height = `${start * ROW_H}px`;
  topSpacer.id = 'spacer-top';
  frag.appendChild(topSpacer);

  for (let i = start; i < end; i++) {
    frag.appendChild(buildRow(rows[i], i));
  }

  // Spacer row at the bottom
  const bottomSpacer = document.createElement('tr');
  const bottomH = Math.max(0, (rows.length - end) * ROW_H);
  bottomSpacer.style.height = `${bottomH}px`;
  bottomSpacer.id = 'spacer-bottom';
  frag.appendChild(bottomSpacer);

  // Replace tbody content (keep table structure)
  tbodyEl.replaceChildren(frag);
}

/** Re-apply selection classes to currently rendered rows without a full re-render. */
function refreshRowHighlights(): void {
  for (const tr of tbodyEl.querySelectorAll<HTMLTableRowElement>('.commit-row')) {
    const sha = tr.dataset['sha'] ?? '';
    tr.classList.toggle('selected', sha === selectedSha && multiSelectedShas.length === 0);
    tr.classList.toggle('multi-selected', multiSelectedShas.includes(sha));
  }
}

function onScroll(): void {
  dismissContextMenu();
  renderVisible();

  // Trigger load-more when within 300px of the bottom
  if (!isLoading && hasMore) {
    const { scrollTop, scrollHeight, clientHeight } = graphPane;
    if (scrollTop + clientHeight >= scrollHeight - 300) {
      loadMore();
    }
  }
}

// ─── Row rendering ────────────────────────────────────────────────────────────

function buildRow(row: GraphRow, _index: number): HTMLTableRowElement {
  const tr = document.createElement('tr');
  tr.className = 'commit-row';
  if (searchMatchedShas !== null) {
    tr.classList.add(searchMatchedShas.has(row.sha) ? 'search-match' : 'search-dim');
  }
  tr.dataset['sha'] = row.sha;

  const isMultiSelected = multiSelectedShas.includes(row.sha);
  const isSingleSelected = row.sha === selectedSha && multiSelectedShas.length === 0;

  if (isSingleSelected) tr.classList.add('selected');
  if (isMultiSelected) tr.classList.add('multi-selected');

  // Click handler: supports Shift+click (range) and Ctrl/Cmd+click (toggle)
  tr.addEventListener('click', (e: MouseEvent) => onRowClick(e, row.sha));
  tr.addEventListener('contextmenu', (e: MouseEvent) => onRowRightClick(e, row.sha));

  // 1. Graph SVG
  const tdGraph = document.createElement('td');
  tdGraph.className = 'td-graph';
  tdGraph.appendChild(buildGraphSvg(row));
  tr.appendChild(tdGraph);

  // 2. Refs (branch/tag labels)
  const tdRefs = document.createElement('td');
  tdRefs.className = 'td-refs';
  if (row.refs.length > 0) {
    const container = el('div', 'refs-container');
    for (const ref of row.refs) {
      const chip = el('span', `ref-label ${ref.type}${ref.isHead ? ' head' : ''}`);
      chip.textContent = ref.name;
      chip.title = ref.fullName;
      container.appendChild(chip);
    }
    tdRefs.appendChild(container);
  }
  tr.appendChild(tdRefs);

  // 3. Subject
  const tdSubject = document.createElement('td');
  tdSubject.className = 'td-subject';
  tdSubject.textContent = row.subject;
  tdSubject.title = row.subject;
  tr.appendChild(tdSubject);

  // 4. Short SHA
  const tdSha = document.createElement('td');
  tdSha.className = 'td-sha';
  tdSha.textContent = row.shortSha;
  tr.appendChild(tdSha);

  // 5. Author
  const tdAuthor = document.createElement('td');
  tdAuthor.className = 'td-author';
  tdAuthor.textContent = row.author;
  tdAuthor.title = row.author;
  tr.appendChild(tdAuthor);

  // 6. Date
  const tdDate = document.createElement('td');
  tdDate.className = 'td-date';
  tdDate.textContent = formatDate(row.timestamp);
  tr.appendChild(tdDate);

  return tr;
}

// ─── Click handling ───────────────────────────────────────────────────────────

function onRowClick(e: MouseEvent, sha: string): void {
  dismissContextMenu();

  const ctrl = e.ctrlKey || e.metaKey;
  const shift = e.shiftKey;

  if (shift && anchorSha) {
    // Range-select from anchor to this row
    selectRange(anchorSha, sha);
  } else if (ctrl) {
    // Toggle individual row
    toggleMultiSelect(sha);
    anchorSha = sha;
  } else {
    // Plain click: clear multi-select, single-select this commit
    if (multiSelectedShas.length > 0) {
      multiSelectedShas = [];
      anchorSha = null;
    }
    anchorSha = sha;
    selectCommit(sha);
    return; // selectCommit handles the refresh
  }

  syncSquashBar();
  refreshRowHighlights();
}

function onRowRightClick(e: MouseEvent, sha: string): void {
  e.preventDefault();
  e.stopPropagation();

  // If the right-clicked row is not in the multi-selection, select it alone
  if (!multiSelectedShas.includes(sha)) {
    multiSelectedShas = [sha];
    anchorSha = sha;
    selectedSha = null;
    syncSquashBar();
    refreshRowHighlights();
  }

  showContextMenu(e.clientX, e.clientY);
}

/** Select a contiguous range between two SHAs (inclusive). */
function selectRange(fromSha: string, toSha: string): void {
  const fromIdx = rows.findIndex(r => r.sha === fromSha);
  const toIdx = rows.findIndex(r => r.sha === toSha);
  if (fromIdx === -1 || toIdx === -1) return;

  const lo = Math.min(fromIdx, toIdx);
  const hi = Math.max(fromIdx, toIdx);
  multiSelectedShas = rows.slice(lo, hi + 1).map(r => r.sha);
  selectedSha = null;
}

function toggleMultiSelect(sha: string): void {
  const idx = multiSelectedShas.indexOf(sha);
  if (idx === -1) {
    multiSelectedShas.push(sha);
    selectedSha = null;
  } else {
    multiSelectedShas.splice(idx, 1);
    if (multiSelectedShas.length === 0) {
      // Fall back to single-select
      selectedSha = sha;
    }
  }
}

function clearMultiSelect(): void {
  multiSelectedShas = [];
  anchorSha = null;
  syncSquashBar();
  refreshRowHighlights();
}

// ─── Context menu ─────────────────────────────────────────────────────────────

function showContextMenu(x: number, y: number): void {
  dismissContextMenu();

  const menu = document.createElement('div');
  menu.id = 'context-menu';
  menu.className = 'context-menu';

  const count = multiSelectedShas.length;

  if (count >= 2) {
    const squashItem = document.createElement('div');
    squashItem.className = 'context-menu-item';
    squashItem.textContent = `Squash ${count} commits…`;
    squashItem.addEventListener('click', (e) => {
      e.stopPropagation();
      dismissContextMenu();
      onSquashClick();
    });
    menu.appendChild(squashItem);
  } else {
    const info = document.createElement('div');
    info.className = 'context-menu-item context-menu-disabled';
    info.textContent = 'Select 2+ commits to squash';
    menu.appendChild(info);
  }

  // Position within viewport
  document.body.appendChild(menu);
  const menuRect = menu.getBoundingClientRect();
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  menu.style.left = `${Math.min(x, vw - menuRect.width - 4)}px`;
  menu.style.top = `${Math.min(y, vh - menuRect.height - 4)}px`;

  contextMenu = menu;
}

function dismissContextMenu(): void {
  if (contextMenu) {
    contextMenu.remove();
    contextMenu = null;
  }
}

// ─── Squash bar ───────────────────────────────────────────────────────────────

function syncSquashBar(): void {
  const count = multiSelectedShas.length;
  if (count >= 2) {
    squashBar.style.display = 'flex';
    syncSquashBarLabel();
    if (squashBarBtn) {
      squashBarBtn.textContent = `Squash ${count} commits`;
      squashBarBtn.disabled = squashInProgress;
    }
  } else {
    squashBar.style.display = 'none';
  }
}

function syncSquashBarLabel(): void {
  if (!squashBarLabel) return;
  const count = multiSelectedShas.length;
  squashBarLabel.textContent = `${count} commits selected`;
  squashBarLabel.classList.remove('squash-bar-error');
}

function onSquashClick(): void {
  if (squashInProgress || multiSelectedShas.length < 2) return;
  // Send SHAs in display order (newest→oldest, matching rows[] order)
  vscode.postMessage({ type: 'squash', shas: [...multiSelectedShas] });
}

// ─── SVG graph cell ───────────────────────────────────────────────────────────

const SVG_NS = 'http://www.w3.org/2000/svg';

function buildGraphSvg(row: GraphRow): SVGElement {
  const svgW = row.width * COL_W + 4;
  const svgH = ROW_H;
  const midY = svgH / 2;

  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('width', String(svgW));
  svg.setAttribute('height', String(svgH));
  svg.setAttribute('viewBox', `0 0 ${svgW} ${svgH}`);
  svg.setAttribute('xmlns', SVG_NS);

  // ── Top-half lines (y=0 → y=midY) ──
  for (const e of row.topEdges) {
    const x1 = laneX(e.fromLane);
    const x2 = laneX(e.toLane);
    svg.appendChild(makePath(x1, 0, x2, midY, e.color, e.fromLane === e.toLane));
  }

  // ── Bottom-half lines (y=midY → y=svgH) ──
  for (const e of row.bottomEdges) {
    const x1 = laneX(e.fromLane);
    const x2 = laneX(e.toLane);
    svg.appendChild(makePath(x1, midY, x2, svgH, e.color, e.fromLane === e.toLane));
  }

  // ── Commit node (circle) ──
  const cx = laneX(row.lane);
  const circle = document.createElementNS(SVG_NS, 'circle');
  circle.setAttribute('cx', String(cx));
  circle.setAttribute('cy', String(midY));
  circle.setAttribute('r', String(NODE_R));
  circle.setAttribute('fill', row.color);
  circle.setAttribute('stroke', darken(row.color, 0.35));
  circle.setAttribute('stroke-width', '1');
  svg.appendChild(circle);

  return svg;
}

function laneX(lane: number): number {
  return lane * COL_W + COL_W / 2;
}

/**
 * Draw a line from (x1, y1) to (x2, y2).
 * Straight vertical lines use a simple `<line>` element.
 * Diagonal lines use a cubic Bézier for a smooth curve.
 */
function makePath(x1: number, y1: number, x2: number, y2: number, color: string, straight: boolean): SVGElement {
  if (straight || x1 === x2) {
    const line = document.createElementNS(SVG_NS, 'line');
    line.setAttribute('x1', String(x1));
    line.setAttribute('y1', String(y1));
    line.setAttribute('x2', String(x2));
    line.setAttribute('y2', String(y2));
    line.setAttribute('stroke', color);
    line.setAttribute('stroke-width', String(STROKE_W));
    return line;
  }

  // Cubic bezier: control points create a smooth S/C curve
  // cp1 stays at x1 until midpoint, cp2 arrives at x2 from midpoint
  const midY = (y1 + y2) / 2;
  const d = `M ${x1},${y1} C ${x1},${midY} ${x2},${midY} ${x2},${y2}`;
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', d);
  path.setAttribute('fill', 'none');
  path.setAttribute('stroke', color);
  path.setAttribute('stroke-width', String(STROKE_W));
  return path;
}

/** Darken a hex color by multiplying RGB channels by (1 - amount). */
function darken(hex: string, amount: number): string {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  const scale = 1 - amount;
  const toHex = (n: number): string => Math.round(n * scale).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

// ─── Commit selection + detail pane ───────────────────────────────────────────

function selectCommit(sha: string): void {
  // Update selection state
  selectedSha = sha;
  multiSelectedShas = [];

  // Update row highlight (re-query rendered rows)
  for (const tr of tbodyEl.querySelectorAll<HTMLTableRowElement>('.commit-row')) {
    tr.classList.toggle('selected', tr.dataset['sha'] === sha);
    tr.classList.remove('multi-selected');
  }

  // Show loading in detail pane
  detailPane.classList.add('visible');
  detailPane.innerHTML = `<div class="detail-loading">Loading…</div>`;

  // Ask extension for commit detail
  vscode.postMessage({ type: 'selectCommit', sha });
}

function renderDetailContent(sha: string, row: GraphRow | undefined, rawDetail: string): void {
  if (!row) {
    detailPane.innerHTML = `<div class="detail-loading">Not found.</div>`;
    return;
  }

  const header = el('div', 'detail-header');

  const shaDiv = el('div', 'detail-sha');
  shaDiv.textContent = sha;
  header.appendChild(shaDiv);

  const subjectDiv = el('div', 'detail-subject');
  subjectDiv.textContent = row.subject;
  header.appendChild(subjectDiv);

  const metaDiv = el('div', 'detail-meta');
  metaDiv.textContent = `${row.author} · ${formatDateLong(row.timestamp)}`;
  header.appendChild(metaDiv);

  const pre = el('pre', 'detail-body-pre') as HTMLPreElement;
  // Show the full git show output, trimming the header lines already displayed
  // (git show --stat --patch starts with commit/author/date/subject lines)
  pre.textContent = rawDetail;

  detailPane.replaceChildren(header, pre);
}

// ─── Keyboard handling ────────────────────────────────────────────────────────

function onKeyDown(e: KeyboardEvent): void {
  if (e.key === 'Escape') {
    dismissContextMenu();
    if (multiSelectedShas.length > 0) {
      clearMultiSelect();
    }
  }
}

// ─── Load more ────────────────────────────────────────────────────────────────

function loadMore(): void {
  if (isLoading || !hasMore) return;
  isLoading = true;
  if (loadMoreBtn) {
    loadMoreBtn.disabled = true;
    loadMoreBtn.textContent = 'Loading…';
  }
  vscode.postMessage({ type: 'loadMore' });
}

function syncLoadMoreRow(): void {
  if (!loadMoreRow) return;
  loadMoreRow.style.display = hasMore ? '' : 'none';
  if (loadMoreBtn) {
    loadMoreBtn.disabled = false;
    loadMoreBtn.textContent = 'Load more commits…';
  }
  // Update scroll container height to account for load-more row
  scrollContainer.style.height = `${rows.length * ROW_H + (hasMore ? 32 : 0)}px`;
}

// ─── Detail pane resize ───────────────────────────────────────────────────────

function setupResizeHandle(): void {
  let startX = 0;
  let startWidth = 0;
  let dragging = false;

  resizeHandle.addEventListener('mousedown', (e: MouseEvent) => {
    dragging = true;
    startX = e.clientX;
    startWidth = detailPane.offsetWidth;
    resizeHandle.classList.add('dragging');
    e.preventDefault();
  });

  document.addEventListener('mousemove', (e: MouseEvent) => {
    if (!dragging) return;
    const delta = startX - e.clientX; // dragging left increases detail width
    const newWidth = Math.max(200, Math.min(600, startWidth + delta));
    detailPane.style.width = `${newWidth}px`;
    document.documentElement.style.setProperty('--detail-width', `${newWidth}px`);
  });

  document.addEventListener('mouseup', () => {
    if (!dragging) return;
    dragging = false;
    resizeHandle.classList.remove('dragging');
  });
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (className) e.className = className;
  return e;
}

function formatDate(unixSec: number): string {
  const d = new Date(unixSec * 1000);
  const now = new Date();
  const diffMs = now.getTime() - d.getTime();
  const diffDays = Math.floor(diffMs / 86_400_000);

  if (diffDays === 0) return 'today';
  if (diffDays === 1) return 'yesterday';
  if (diffDays < 7) return `${diffDays}d ago`;
  if (diffDays < 30) return `${Math.floor(diffDays / 7)}w ago`;
  if (diffDays < 365) return `${Math.floor(diffDays / 30)}mo ago`;
  return `${Math.floor(diffDays / 365)}y ago`;
}

function formatDateLong(unixSec: number): string {
  return new Date(unixSec * 1000).toLocaleString();
}

function updateCountLabel(): void {
  const suffix = hasMore ? '+' : '';
  commitCountEl.textContent = `${rows.length}${suffix} commits`;
}
