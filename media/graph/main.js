"use strict";
(() => {
  // media/graph/main.ts
  var vscode = acquireVsCodeApi();
  var ROW_H = 28;
  var COL_W = 20;
  var NODE_R = 4.5;
  var STROKE_W = 1.5;
  var BUFFER_ROWS = 40;
  var rows = [];
  var hasMore = false;
  var isLoading = false;
  var selectedSha = null;
  var visibleStart = 0;
  var visibleEnd = 0;
  var searchMatchedShas = null;
  var searchDebounceTimer;
  var graphPane;
  var scrollContainer;
  var commitTable;
  var tbodyEl;
  var detailPane;
  var repoNameEl;
  var commitCountEl;
  var loadMoreRow;
  var loadMoreBtn;
  var resizeHandle;
  var searchInput;
  var searchTypeSelect;
  var searchClearBtn;
  var noResultsEl;
  window.addEventListener("message", (event) => {
    const msg = event.data;
    switch (msg.type) {
      case "init":
        handleInit(msg);
        break;
      case "append":
        handleAppend(msg);
        break;
      case "commitDetail":
        handleCommitDetail(msg);
        break;
      case "searchResult":
        handleSearchResult(msg);
        break;
    }
  });
  document.addEventListener("DOMContentLoaded", () => {
    buildShell();
    vscode.postMessage({ type: "ready" });
  });
  function handleInit(msg) {
    rows = msg.rows;
    hasMore = msg.hasMore;
    isLoading = false;
    repoNameEl.textContent = msg.repoName;
    updateCountLabel();
    renderAll();
    syncLoadMoreRow();
  }
  function handleAppend(msg) {
    rows.push(...msg.rows);
    hasMore = msg.hasMore;
    isLoading = false;
    updateCountLabel();
    syncLoadMoreRow();
    renderVisible();
  }
  function handleCommitDetail(msg) {
    const row = rows.find((r) => r.sha === msg.sha);
    renderDetailContent(msg.sha, row, msg.detail);
  }
  function handleSearchResult(msg) {
    applySearchHighlight(
      msg.matchedShas === null ? null : new Set(msg.matchedShas)
    );
  }
  function dispatchSearch(query, searchType) {
    if (searchType === "sha") {
      const lower = query.toLowerCase();
      const matched = new Set(
        rows.filter((r) => r.sha.toLowerCase().startsWith(lower)).map((r) => r.sha)
      );
      applySearchHighlight(matched);
    } else {
      vscode.postMessage({ type: "search", query, searchType });
    }
  }
  function dispatchClearSearch() {
    applySearchHighlight(null);
    vscode.postMessage({ type: "clearSearch" });
  }
  function applySearchHighlight(matched) {
    searchMatchedShas = matched;
    noResultsEl.style.display = matched !== null && matched.size === 0 ? "" : "none";
    visibleStart = 0;
    visibleEnd = 0;
    renderVisible();
  }
  function buildShell() {
    const app = document.getElementById("app");
    app.innerHTML = "";
    const header = el("div", "graph-header");
    header.id = "graph-header";
    repoNameEl = el("span", "");
    repoNameEl.id = "repo-name";
    commitCountEl = el("span", "");
    commitCountEl.id = "commit-count";
    const searchContainer = el("div", "search-container");
    searchTypeSelect = document.createElement("select");
    searchTypeSelect.id = "search-type";
    searchTypeSelect.title = "Search type";
    ["message", "author", "sha", "file"].forEach((type) => {
      const opt = document.createElement("option");
      opt.value = type;
      opt.textContent = type.charAt(0).toUpperCase() + type.slice(1);
      searchTypeSelect.appendChild(opt);
    });
    searchInput = document.createElement("input");
    searchInput.type = "text";
    searchInput.id = "search-input";
    searchInput.className = "search-input";
    searchInput.placeholder = "Search commits\u2026";
    searchInput.setAttribute("autocomplete", "off");
    searchInput.setAttribute("spellcheck", "false");
    searchClearBtn = document.createElement("button");
    searchClearBtn.id = "search-clear-btn";
    searchClearBtn.className = "search-clear-btn";
    searchClearBtn.textContent = "\xD7";
    searchClearBtn.title = "Clear search";
    searchClearBtn.style.display = "none";
    searchContainer.append(searchTypeSelect, searchInput, searchClearBtn);
    header.append(repoNameEl, commitCountEl, searchContainer);
    app.appendChild(header);
    const body = el("div", "");
    body.id = "graph-body";
    graphPane = el("div", "");
    graphPane.id = "graph-pane";
    scrollContainer = el("div", "");
    scrollContainer.id = "graph-scroll-container";
    commitTable = document.createElement("table");
    commitTable.id = "commit-table";
    const colgroup = document.createElement("colgroup");
    ["col-graph", "col-refs", "col-subject", "col-sha", "col-author", "col-date"].forEach((cls) => {
      const c = document.createElement("col");
      c.className = cls;
      colgroup.appendChild(c);
    });
    commitTable.appendChild(colgroup);
    tbodyEl = document.createElement("tbody");
    commitTable.appendChild(tbodyEl);
    loadMoreRow = document.createElement("tr");
    loadMoreRow.id = "load-more-row";
    loadMoreRow.style.display = "none";
    const loadMoreTd = document.createElement("td");
    loadMoreTd.colSpan = 6;
    loadMoreBtn = document.createElement("button");
    loadMoreBtn.id = "load-more-btn";
    loadMoreBtn.textContent = "Load more commits\u2026";
    loadMoreBtn.addEventListener("click", loadMore);
    loadMoreTd.appendChild(loadMoreBtn);
    loadMoreRow.appendChild(loadMoreTd);
    commitTable.appendChild(loadMoreRow);
    scrollContainer.appendChild(commitTable);
    graphPane.appendChild(scrollContainer);
    noResultsEl = el("div", "");
    noResultsEl.id = "no-results";
    noResultsEl.textContent = "No commits match your search.";
    noResultsEl.style.display = "none";
    graphPane.appendChild(noResultsEl);
    searchInput.addEventListener("input", () => {
      const query = searchInput.value.trim();
      searchClearBtn.style.display = query ? "" : "none";
      clearTimeout(searchDebounceTimer);
      if (!query) {
        dispatchClearSearch();
        return;
      }
      searchDebounceTimer = setTimeout(() => {
        dispatchSearch(query, searchTypeSelect.value);
      }, 300);
    });
    searchClearBtn.addEventListener("click", () => {
      searchInput.value = "";
      searchClearBtn.style.display = "none";
      clearTimeout(searchDebounceTimer);
      dispatchClearSearch();
    });
    searchTypeSelect.addEventListener("change", () => {
      const query = searchInput.value.trim();
      if (!query)
        return;
      clearTimeout(searchDebounceTimer);
      dispatchSearch(query, searchTypeSelect.value);
    });
    resizeHandle = el("div", "");
    resizeHandle.id = "resize-handle";
    setupResizeHandle();
    detailPane = el("div", "");
    detailPane.id = "detail-pane";
    body.append(graphPane, resizeHandle, detailPane);
    app.appendChild(body);
    graphPane.addEventListener("scroll", onScroll, { passive: true });
  }
  function renderAll() {
    scrollContainer.style.height = `${rows.length * ROW_H + 32}px`;
    visibleStart = 0;
    visibleEnd = 0;
    renderVisible();
  }
  function renderVisible() {
    if (rows.length === 0)
      return;
    const scrollTop = graphPane.scrollTop;
    const viewportH = graphPane.clientHeight;
    const rawStart = Math.floor(scrollTop / ROW_H);
    const rawEnd = Math.ceil((scrollTop + viewportH) / ROW_H);
    const start = Math.max(0, rawStart - BUFFER_ROWS);
    const end = Math.min(rows.length, rawEnd + BUFFER_ROWS);
    if (start === visibleStart && end === visibleEnd)
      return;
    visibleStart = start;
    visibleEnd = end;
    const frag = document.createDocumentFragment();
    const topSpacer = document.createElement("tr");
    topSpacer.style.height = `${start * ROW_H}px`;
    topSpacer.id = "spacer-top";
    frag.appendChild(topSpacer);
    for (let i = start; i < end; i++) {
      frag.appendChild(buildRow(rows[i], i));
    }
    const bottomSpacer = document.createElement("tr");
    const bottomH = Math.max(0, (rows.length - end) * ROW_H);
    bottomSpacer.style.height = `${bottomH}px`;
    bottomSpacer.id = "spacer-bottom";
    frag.appendChild(bottomSpacer);
    tbodyEl.replaceChildren(frag);
  }
  function onScroll() {
    renderVisible();
    if (!isLoading && hasMore) {
      const { scrollTop, scrollHeight, clientHeight } = graphPane;
      if (scrollTop + clientHeight >= scrollHeight - 300) {
        loadMore();
      }
    }
  }
  function buildRow(row, _index) {
    const tr = document.createElement("tr");
    tr.className = "commit-row";
    if (row.sha === selectedSha)
      tr.classList.add("selected");
    if (searchMatchedShas !== null) {
      tr.classList.add(searchMatchedShas.has(row.sha) ? "search-match" : "search-dim");
    }
    tr.dataset["sha"] = row.sha;
    tr.addEventListener("click", () => selectCommit(row.sha));
    const tdGraph = document.createElement("td");
    tdGraph.className = "td-graph";
    tdGraph.appendChild(buildGraphSvg(row));
    tr.appendChild(tdGraph);
    const tdRefs = document.createElement("td");
    tdRefs.className = "td-refs";
    if (row.refs.length > 0) {
      const container = el("div", "refs-container");
      for (const ref of row.refs) {
        const chip = el("span", `ref-label ${ref.type}${ref.isHead ? " head" : ""}`);
        chip.textContent = ref.name;
        chip.title = ref.fullName;
        container.appendChild(chip);
      }
      tdRefs.appendChild(container);
    }
    tr.appendChild(tdRefs);
    const tdSubject = document.createElement("td");
    tdSubject.className = "td-subject";
    tdSubject.textContent = row.subject;
    tdSubject.title = row.subject;
    tr.appendChild(tdSubject);
    const tdSha = document.createElement("td");
    tdSha.className = "td-sha";
    tdSha.textContent = row.shortSha;
    tr.appendChild(tdSha);
    const tdAuthor = document.createElement("td");
    tdAuthor.className = "td-author";
    tdAuthor.textContent = row.author;
    tdAuthor.title = row.author;
    tr.appendChild(tdAuthor);
    const tdDate = document.createElement("td");
    tdDate.className = "td-date";
    tdDate.textContent = formatDate(row.timestamp);
    tr.appendChild(tdDate);
    return tr;
  }
  var SVG_NS = "http://www.w3.org/2000/svg";
  function buildGraphSvg(row) {
    const svgW = row.width * COL_W + 4;
    const svgH = ROW_H;
    const midY = svgH / 2;
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("width", String(svgW));
    svg.setAttribute("height", String(svgH));
    svg.setAttribute("viewBox", `0 0 ${svgW} ${svgH}`);
    svg.setAttribute("xmlns", SVG_NS);
    for (const e of row.topEdges) {
      const x1 = laneX(e.fromLane);
      const x2 = laneX(e.toLane);
      svg.appendChild(makePath(x1, 0, x2, midY, e.color, e.fromLane === e.toLane));
    }
    for (const e of row.bottomEdges) {
      const x1 = laneX(e.fromLane);
      const x2 = laneX(e.toLane);
      svg.appendChild(makePath(x1, midY, x2, svgH, e.color, e.fromLane === e.toLane));
    }
    const cx = laneX(row.lane);
    const circle = document.createElementNS(SVG_NS, "circle");
    circle.setAttribute("cx", String(cx));
    circle.setAttribute("cy", String(midY));
    circle.setAttribute("r", String(NODE_R));
    circle.setAttribute("fill", row.color);
    circle.setAttribute("stroke", darken(row.color, 0.35));
    circle.setAttribute("stroke-width", "1");
    svg.appendChild(circle);
    return svg;
  }
  function laneX(lane) {
    return lane * COL_W + COL_W / 2;
  }
  function makePath(x1, y1, x2, y2, color, straight) {
    if (straight || x1 === x2) {
      const line = document.createElementNS(SVG_NS, "line");
      line.setAttribute("x1", String(x1));
      line.setAttribute("y1", String(y1));
      line.setAttribute("x2", String(x2));
      line.setAttribute("y2", String(y2));
      line.setAttribute("stroke", color);
      line.setAttribute("stroke-width", String(STROKE_W));
      return line;
    }
    const midY = (y1 + y2) / 2;
    const d = `M ${x1},${y1} C ${x1},${midY} ${x2},${midY} ${x2},${y2}`;
    const path = document.createElementNS(SVG_NS, "path");
    path.setAttribute("d", d);
    path.setAttribute("fill", "none");
    path.setAttribute("stroke", color);
    path.setAttribute("stroke-width", String(STROKE_W));
    return path;
  }
  function darken(hex, amount) {
    const r = parseInt(hex.slice(1, 3), 16);
    const g = parseInt(hex.slice(3, 5), 16);
    const b = parseInt(hex.slice(5, 7), 16);
    const scale = 1 - amount;
    const toHex = (n) => Math.round(n * scale).toString(16).padStart(2, "0");
    return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
  }
  function selectCommit(sha) {
    selectedSha = sha;
    for (const tr of tbodyEl.querySelectorAll(".commit-row")) {
      tr.classList.toggle("selected", tr.dataset["sha"] === sha);
    }
    detailPane.classList.add("visible");
    detailPane.innerHTML = `<div class="detail-loading">Loading\u2026</div>`;
    vscode.postMessage({ type: "selectCommit", sha });
  }
  function renderDetailContent(sha, row, rawDetail) {
    if (!row) {
      detailPane.innerHTML = `<div class="detail-loading">Not found.</div>`;
      return;
    }
    const header = el("div", "detail-header");
    const shaDiv = el("div", "detail-sha");
    shaDiv.textContent = sha;
    header.appendChild(shaDiv);
    const subjectDiv = el("div", "detail-subject");
    subjectDiv.textContent = row.subject;
    header.appendChild(subjectDiv);
    const metaDiv = el("div", "detail-meta");
    metaDiv.textContent = `${row.author} \xB7 ${formatDateLong(row.timestamp)}`;
    header.appendChild(metaDiv);
    const pre = el("pre", "detail-body-pre");
    pre.textContent = rawDetail;
    detailPane.replaceChildren(header, pre);
  }
  function loadMore() {
    if (isLoading || !hasMore)
      return;
    isLoading = true;
    if (loadMoreBtn) {
      loadMoreBtn.disabled = true;
      loadMoreBtn.textContent = "Loading\u2026";
    }
    vscode.postMessage({ type: "loadMore" });
  }
  function syncLoadMoreRow() {
    if (!loadMoreRow)
      return;
    loadMoreRow.style.display = hasMore ? "" : "none";
    if (loadMoreBtn) {
      loadMoreBtn.disabled = false;
      loadMoreBtn.textContent = "Load more commits\u2026";
    }
    scrollContainer.style.height = `${rows.length * ROW_H + (hasMore ? 32 : 0)}px`;
  }
  function setupResizeHandle() {
    let startX = 0;
    let startWidth = 0;
    let dragging = false;
    resizeHandle.addEventListener("mousedown", (e) => {
      dragging = true;
      startX = e.clientX;
      startWidth = detailPane.offsetWidth;
      resizeHandle.classList.add("dragging");
      e.preventDefault();
    });
    document.addEventListener("mousemove", (e) => {
      if (!dragging)
        return;
      const delta = startX - e.clientX;
      const newWidth = Math.max(200, Math.min(600, startWidth + delta));
      detailPane.style.width = `${newWidth}px`;
      document.documentElement.style.setProperty("--detail-width", `${newWidth}px`);
    });
    document.addEventListener("mouseup", () => {
      if (!dragging)
        return;
      dragging = false;
      resizeHandle.classList.remove("dragging");
    });
  }
  function el(tag, className) {
    const e = document.createElement(tag);
    if (className)
      e.className = className;
    return e;
  }
  function formatDate(unixSec) {
    const d = new Date(unixSec * 1e3);
    const now = /* @__PURE__ */ new Date();
    const diffMs = now.getTime() - d.getTime();
    const diffDays = Math.floor(diffMs / 864e5);
    if (diffDays === 0)
      return "today";
    if (diffDays === 1)
      return "yesterday";
    if (diffDays < 7)
      return `${diffDays}d ago`;
    if (diffDays < 30)
      return `${Math.floor(diffDays / 7)}w ago`;
    if (diffDays < 365)
      return `${Math.floor(diffDays / 30)}mo ago`;
    return `${Math.floor(diffDays / 365)}y ago`;
  }
  function formatDateLong(unixSec) {
    return new Date(unixSec * 1e3).toLocaleString();
  }
  function updateCountLabel() {
    const suffix = hasMore ? "+" : "";
    commitCountEl.textContent = `${rows.length}${suffix} commits`;
  }
})();
//# sourceMappingURL=main.js.map
