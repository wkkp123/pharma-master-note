(() => {
  const DATA = window.MASTER_DATA || {
    integrated: [],
    pharmacology: [],
    km_herbs: [],
    preventive: [],
    meta: {},
  };
  const STORAGE_KEY = "pharma_master_note_state_v1";

  const defaultState = {
    checks: {},
    memos: {},
    labels: { 1: "체크 1", 2: "체크 2", 3: "체크 3" },
  };

  let saved = loadState();
  let currentTab = "integrated";
  let currentCat = "ALL";
  let currentChkFilter = "all";
  let currentQuery = "";
  let currentSort = "order";
  let allQsExpanded = false;
  let peekHistory = [];

  const $ = (id) => document.getElementById(id);

  const ITEM_MAP = new Map();
  function indexItems() {
    [...DATA.integrated, ...DATA.pharmacology, ...DATA.km_herbs, ...DATA.preventive].forEach((item) => {
      ITEM_MAP.set(item.id, item);
    });
  }
  indexItems();

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return structuredClone(defaultState);
      const parsed = JSON.parse(raw);
      return {
        checks: parsed.checks || {},
        memos: parsed.memos || {},
        labels: { ...defaultState.labels, ...(parsed.labels || {}) },
      };
    } catch {
      return structuredClone(defaultState);
    }
  }

  function saveState() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
    updateCounts();
  }

  function getAllItems() {
    return [...DATA.integrated, ...DATA.pharmacology, ...DATA.km_herbs, ...DATA.preventive];
  }

  function findItemById(id) {
    return ITEM_MAP.get(id);
  }

  function getChecks(id) {
    return saved.checks[id] || [];
  }

  function toggleCheck(id, num) {
    const arr = new Set(getChecks(id));
    if (arr.has(num)) arr.delete(num);
    else arr.add(num);
    saved.checks[id] = [...arr].sort();
    if (saved.checks[id].length === 0) delete saved.checks[id];
    saveState();
    render();
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  // ---- Visual Readability Formatters ----

  // Split top-level comma/semicolon items respecting parentheses
  function splitTopLevel(str, delimiters = [",", ";"]) {
    const out = [];
    let cur = "";
    let depth = 0;
    for (let i = 0; i < str.length; i++) {
      const ch = str[i];
      if (ch === "(" || ch === "[") depth++;
      else if (ch === ")" || ch === "]") depth = Math.max(0, depth - 1);
      if (depth === 0 && delimiters.includes(ch)) {
        if (cur.trim()) out.push(cur.trim());
        cur = "";
      } else {
        cur += ch;
      }
    }
    if (cur.trim()) out.push(cur.trim());
    return out;
  }

  // Highlight arrows and key mechanism tokens inside escaped HTML
  function enhanceInline(text) {
    let html = escapeHtml(text);
    // Highlight arrows nicely
    html = html.replace(/→/g, '<span class="inline-arrow">→</span>');
    html = html.replace(/↔/g, '<span class="inline-arrow">↔</span>');
    // Highlight "주의: ..." warnings
    html = html.replace(/(주의:[^<\n]+)/g, '<span class="inline-caution">⚠️ $1</span>');
    // Highlight key targets / biomarkers / receptors
    html = html.replace(
      /\b(GABA|NMDA|AChE|COX-1|COX-2|NF-κB|iNOS|TNF-α|IL-6|IL-1β|CYP450|CYP3A4|CYP2D6|CYP2C9|CYP1A2|CYP4B1|CYP2E1|SGLT2|DPP-4|GLP-1|PPAR-γ|PPAR-α|NOAEL|LOAEL|LD50|ED50|EC50|Emax|NAPQI|GST|GSH-Px|GSH|SOD|Catalase|Ames test|Warfarin|Heparin|Aspirin|Digoxin|Atropine|Spironolactone|Cimetidine|Metformin|Propranolol|Ephedrine|Asarone|Gastrodin|Berberine|Glycyrrhizin|Amygdalin|Paraquat|4-Ipomeanol|Dantrolene|Ethosuximide|Carbidopa|Levodopa|Ciprofloxacin|Chloramphenicol|DNA gyrase|Na⁺\/K⁺-ATPase|H⁺\/K⁺-ATPase|Proton pump|5α-reductase|β-1,3-glucan|β-glucosidase)\b/g,
      '<code class="kw-token">$1</code>'
    );
    return html;
  }

  // Format a single bullet point: if "Term(Detail)" -> bold Term + subtle detail
  function formatPointItem(rawItem) {
    const trimmed = rawItem.replace(/^\.\s*/, "").replace(/\.$/, "").trim();
    if (!trimmed) return "";

    // Pattern: "Term(detail)" or "Term (detail)"
    const m = trimmed.match(/^([^(]{1,36}?)\s*\((.+)\)(.*)$/);
    if (m) {
      const head = m[1].trim();
      const inner = m[2].trim();
      const tail = m[3].trim();
      return `
        <div class="pt-row">
          <span class="pt-head">${enhanceInline(head)}</span>
          <span class="pt-detail">${enhanceInline(inner)}${tail ? " " + enhanceInline(tail) : ""}</span>
        </div>`;
    }

    // Pattern: "Label: content"
    const cIdx = trimmed.indexOf(":");
    if (cIdx > 0 && cIdx < 24) {
      const head = trimmed.slice(0, cIdx).trim();
      const body = trimmed.slice(cIdx + 1).trim();
      return `
        <div class="pt-row">
          <span class="pt-head">${enhanceInline(head)}</span>
          <span class="pt-detail">${enhanceInline(body)}</span>
        </div>`;
    }

    return `<div class="pt-row pt-plain">${enhanceInline(trimmed)}</div>`;
  }

  // Turn a dense summary string into structured visual mini-blocks
  function renderStructuredSummary(text) {
    if (!text) return "";
    // Split into sentences/sections by ". " or " / " outside parentheses
    const sections = [];
    let cur = "";
    let depth = 0;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (ch === "(") depth++;
      else if (ch === ")") depth = Math.max(0, depth - 1);
      if (depth === 0 && ch === "." && (i === text.length - 1 || text[i + 1] === " ")) {
        if (cur.trim()) sections.push(cur.trim());
        cur = "";
      } else {
        cur += ch;
      }
    }
    if (cur.trim()) sections.push(cur.trim());

    const blocksHtml = sections
      .map((sec) => {
        // Check if section has a leading "Title: ..." before top-level items
        let secTitle = "";
        let body = sec;
        const colonIdx = sec.indexOf(":");
        const firstParen = sec.indexOf("(");
        if (colonIdx > 0 && colonIdx < 22 && (firstParen === -1 || colonIdx < firstParen)) {
          secTitle = sec.slice(0, colonIdx).trim();
          body = sec.slice(colonIdx + 1).trim();
        }
        const items = splitTopLevel(body, [",", ";"]);
        if (items.length <= 1 && !secTitle) {
          return `<div class="summary-block single-block">${formatPointItem(sec)}</div>`;
        }
        return `
          <div class="summary-block">
            ${secTitle ? `<div class="summary-block-title">${escapeHtml(secTitle)}</div>` : ""}
            <div class="summary-points">
              ${items.map(formatPointItem).join("")}
            </div>
          </div>`;
      })
      .join("");

    return `<div class="structured-summary-grid">${blocksHtml}</div>`;
  }

  // Render cell content inside integrated compare cards as scannable bullet rows
  function renderCompareBullets(text) {
    if (!text) return "";
    // Split by " / " first for major sub-groups, then top-level commas/semicolons
    const majorParts = text.split(/\s+\/\s+/);
    return majorParts
      .map((part) => {
        const items = splitTopLevel(part, [",", ";"]);
        return `<div class="cmp-group">${items.map(formatPointItem).join("")}</div>`;
      })
      .join('<div class="cmp-divider"></div>');
  }

  // Format question HTML: extract source badge [24 국시] and break choices ①②③④⑤ cleanly
  function formatQuestionHtml(html) {
    let s = String(html || "").trim();
    let badgeHtml = "";
    const srcMatch = s.match(/^(\[[^\]]+\])\s*(?:<br\s*\/?>)?\s*/i);
    if (srcMatch) {
      badgeHtml = `<span class="q-source-badge">${escapeHtml(srcMatch[1])}</span> `;
      s = s.slice(srcMatch[0].length);
    }
    // Insert clean line breaks before circled choice numbers ① ② ③ ④ ⑤ if inline
    s = s.replace(/\s*([①②③④⑤])\s*/g, '<br><span class="q-choice-num">$1</span> ');
    // Clean leading <br>
    s = s.replace(/^(<br\s*\/?>)+/i, "");
    return badgeHtml + s;
  }

  function updateCounts() {
    $("countIntegrated").textContent = DATA.integrated.length;
    $("countPharm").textContent = DATA.pharmacology.length;
    $("countKm").textContent = DATA.km_herbs.length;
    $("countPrev").textContent = DATA.preventive.length;

    let c1 = 0, c2 = 0, c3 = 0, any = 0;
    for (const id of Object.keys(saved.checks)) {
      const arr = saved.checks[id];
      if (arr.length) any++;
      if (arr.includes(1)) c1++;
      if (arr.includes(2)) c2++;
      if (arr.includes(3)) c3++;
    }
    $("countChecked").textContent = any;
    $("filterCnt1").textContent = c1;
    $("filterCnt2").textContent = c2;
    $("filterCnt3").textContent = c3;

    const m = DATA.meta || {};
    $("statsSubtitle").textContent =
      `통합 ${DATA.integrated.length} · 약물학 ${m.total_pharm_qs || 0}문항 · 한방약리 ${DATA.km_herbs.length}카드(${m.total_km_qs || 0}문항) · 예방약학 ${m.total_prev_qs || 0}문항`;

    [1, 2, 3].forEach((n) => {
      document.querySelectorAll(`[data-label-for="${n}"]`).forEach((el) => {
        el.textContent = saved.labels[n] || `체크 ${n}`;
      });
    });
  }

  function getBaseList() {
    if (currentTab === "integrated") return DATA.integrated;
    if (currentTab === "pharmacology") return DATA.pharmacology;
    if (currentTab === "km_herbs") return DATA.km_herbs;
    if (currentTab === "preventive") return DATA.preventive;
    if (currentTab === "checked") return getAllItems().filter((x) => getChecks(x.id).length > 0);
    return [];
  }

  function renderSidebar() {
    const listEl = $("categoryList");
    const base = getBaseList();
    const catCounts = new Map();
    base.forEach((item) => {
      const cat = item.category || "기타";
      catCounts.set(cat, (catCounts.get(cat) || 0) + 1);
    });

    const html = [
      `<button class="cat-item ${currentCat === "ALL" ? "active" : ""}" data-cat="ALL">
        <span>전체 보기</span><span class="cat-badge">${base.length}</span>
      </button>`,
      ...[...catCounts.entries()].map(
        ([cat, cnt]) => `
        <button class="cat-item ${currentCat === cat ? "active" : ""}" data-cat="${escapeHtml(cat)}">
          <span>${escapeHtml(cat)}</span><span class="cat-badge">${cnt}</span>
        </button>`
      ),
    ].join("");

    listEl.innerHTML = html;
    listEl.querySelectorAll(".cat-item").forEach((btn) => {
      btn.addEventListener("click", () => {
        currentCat = btn.dataset.cat;
        render();
      });
    });
  }

  function filterAndSort(items) {
    let out = items.filter((item) => {
      if (currentCat !== "ALL" && (item.category || "기타") !== currentCat) return false;
      const chks = getChecks(item.id);
      if (currentChkFilter === "1" && !chks.includes(1)) return false;
      if (currentChkFilter === "2" && !chks.includes(2)) return false;
      if (currentChkFilter === "3" && !chks.includes(3)) return false;
      if (currentChkFilter === "any" && chks.length === 0) return false;
      if (currentChkFilter === "none" && chks.length > 0) return false;

      if (currentQuery) {
        const hay = JSON.stringify(item).toLowerCase();
        if (!hay.includes(currentQuery.toLowerCase())) return false;
      }
      return true;
    });

    if (currentSort === "name") {
      out = [...out].sort((a, b) => (a.name || "").localeCompare(b.name || "", "ko"));
    } else if (currentSort === "qs_desc") {
      out = [...out].sort((a, b) => ((b.questions || []).length) - ((a.questions || []).length));
    } else if (currentSort === "checked_first") {
      out = [...out].sort((a, b) => getChecks(b.id).length - getChecks(a.id).length);
    }
    return out;
  }

  function renderCrossLinks(links) {
    if (!links) return "";
    const groups = [
      { key: "pharm", label: "💊 약물학", cls: "chip-pharm" },
      { key: "km", label: "🌿 한방약리", cls: "chip-km" },
      { key: "prev", label: "🛡️ 예방약학", cls: "chip-prev" },
    ];
    const rows = groups
      .map((g) => {
        const ids = (links[g.key] || []).filter((id) => ITEM_MAP.has(id));
        if (!ids.length) return "";
        return `
          <div class="link-row">
            <span class="link-row-label">${g.label}</span>
            <div class="chip-grid">
              ${ids
                .map((id) => {
                  const target = ITEM_MAP.get(id);
                  const shortName = target.name.length > 30 ? target.name.slice(0, 30) + "…" : target.name;
                  return `<button class="entity-chip ${g.cls}" data-peek-id="${escapeHtml(id)}">${escapeHtml(shortName)}</button>`;
                })
                .join("")}
            </div>
          </div>`;
      })
      .filter(Boolean);

    if (!rows.length) return "";
    return `<div class="cross-links-box">${rows.join("")}</div>`;
  }

  function renderQuestionsAccordion(item, isPeek = false) {
    const qs = item.questions || [];
    if (!qs.length) return "";

    let filteredQs = qs;
    let autoOpen = allQsExpanded;
    if (currentQuery && !isPeek) {
      const qLower = currentQuery.toLowerCase();
      const hits = qs.filter((q) => (q.q + " " + q.a).toLowerCase().includes(qLower));
      if (hits.length > 0) {
        filteredQs = hits;
        autoOpen = true;
      }
    }

    const qListId = `qlist-${isPeek ? "peek-" : ""}${item.id}`;
    return `
      <div class="qbank-section">
        <button class="qbank-toggle" data-qtoggle="${escapeHtml(qListId)}">
          <span>📝 관련 기출 · 내신 문항 <span class="q-count-pill">${filteredQs.length}${filteredQs.length !== qs.length ? ` / ${qs.length}` : ""}</span></span>
          <span class="q-chevron">${autoOpen ? "▲ 접기" : "▼ 펼치기"}</span>
        </button>
        <div class="qbank-list ${autoOpen ? "" : "hidden"}" id="${escapeHtml(qListId)}">
          ${filteredQs
            .map(
              (q, i) => `
            <div class="q-item">
              <div class="q-front"><span class="q-idx">Q${i + 1}</span> ${formatQuestionHtml(q.q)}</div>
              <div class="q-back blindable-answer"><span class="q-ans-tag">정답</span> ${q.a}</div>
            </div>`
            )
            .join("")}
        </div>
      </div>`;
  }

  function renderCard(item, isPeek = false) {
    const chks = getChecks(item.id);
    const memo = saved.memos[item.id] || "";
    const typeClass = `card-type-${item.type}`;
    const badgeClass =
      item.type === "integrated"
        ? "badge-integrated"
        : item.type === "pharm"
        ? "badge-pharm"
        : item.type === "km"
        ? "badge-km"
        : "badge-prev";

    let bodyHtml = "";

    if (item.type === "integrated") {
      bodyHtml += `<div class="lead-summary">${escapeHtml(item.summary)}</div>`;

      if (item.matrix && item.matrix.length) {
        bodyHtml += `
          <div class="compare-axis-stack blindable-mech">
            ${item.matrix
              .map(
                (row) => `
              <div class="compare-axis-card">
                <div class="compare-axis-header">⚡ ${escapeHtml(row.axis)}</div>
                <div class="compare-two-col">
                  <div class="cmp-col cmp-col-pharm">
                    <div class="cmp-col-title">💊 약물학 (서양약물 · 기전)</div>
                    <div class="cmp-col-body">${renderCompareBullets(row.pharm)}</div>
                  </div>
                  <div class="cmp-col cmp-col-km">
                    <div class="cmp-col-title">🌿 한방약리학 (약재 · 성분 · 기전)</div>
                    <div class="cmp-col-body">${renderCompareBullets(row.km)}</div>
                  </div>
                </div>
                <div class="cmp-prev-strip">
                  <span class="cmp-prev-label">🛡️ 예방약학 연결</span>
                  <div class="cmp-prev-body">${renderCompareBullets(row.prev)}</div>
                </div>
              </div>`
              )
              .join("")}
          </div>`;
      }

      if (item.warnings && item.warnings.length) {
        bodyHtml += `
          <div class="warning-box">
            <div class="warning-box-title">⚠️ 시험 빈출 교차 포인트 & 상호작용 경고</div>
            <div class="warning-list">
              ${item.warnings.map((w) => `<div class="warning-item">${enhanceInline(w)}</div>`).join("")}
            </div>
          </div>`;
      }

      if (item.mnemonic) {
        const tips = item.mnemonic.split(/\s*\/\s*/).filter(Boolean);
        bodyHtml += `
          <div class="mnemonic-box blindable-answer">
            <div class="mnemonic-title">💡 통합 암기 팁</div>
            <div class="mnemonic-chips">
              ${tips.map((t) => `<span class="mnemonic-chip">${enhanceInline(t)}</span>`).join("")}
            </div>
          </div>`;
      }
    } else if (item.type === "km") {
      if (item.constituents) {
        const pills = splitTopLevel(item.constituents, [",", "·"]);
        bodyHtml += `
          <div class="constituent-wrap blindable-mech">
            <span class="constituent-label">🧪 주성분</span>
            <div class="constituent-pills">
              ${pills.map((p) => `<span class="constituent-pill">${escapeHtml(p)}</span>`).join("")}
            </div>
          </div>`;
      }
      if (item.mechanisms && item.mechanisms.length) {
        bodyHtml += `
          <div class="mech-cards blindable-mech">
            ${item.mechanisms
              .map((m) => `<div class="mech-row"><span class="mech-dot"></span><span>${enhanceInline(m)}</span></div>`)
              .join("")}
          </div>`;
      }
    } else {
      bodyHtml += `<div class="blindable-mech">${renderStructuredSummary(item.summary)}</div>`;
    }

    bodyHtml += renderCrossLinks(item.links);
    bodyHtml += renderQuestionsAccordion(item, isPeek);

    return `
      <article class="concept-card ${typeClass}" id="${isPeek ? "peek-" : ""}card-${escapeHtml(item.id)}">
        <div class="card-header">
          <div class="card-title-group">
            <h2 class="card-title blindable-title">${escapeHtml(item.name)}</h2>
            <span class="badge ${badgeClass}">${escapeHtml(item.category || "")}</span>
          </div>
          <div class="card-check-group">
            ${[1, 2, 3]
              .map(
                (n) => `
              <button class="chk-btn ${chks.includes(n) ? "checked" : ""}"
                data-chk-id="${escapeHtml(item.id)}"
                data-num="${n}"
                title="${escapeHtml(saved.labels[n])}">${n}</button>`
              )
              .join("")}
            <button class="memo-toggle-btn ${memo ? "has-memo" : ""}" data-memo-toggle="${isPeek ? "peek-" : ""}${escapeHtml(item.id)}">📝 메모</button>
          </div>
        </div>
        ${bodyHtml}
        <div class="memo-box hidden" id="memo-box-${isPeek ? "peek-" : ""}${escapeHtml(item.id)}">
          <textarea class="memo-textarea" data-memo-input="${escapeHtml(item.id)}" placeholder="나만의 암기법이나 메모를 입력하세요...">${escapeHtml(memo)}</textarea>
        </div>
      </article>`;
  }

  function bindCardEvents(rootEl) {
    rootEl.querySelectorAll(".chk-btn").forEach((btn) => {
      btn.addEventListener("click", () => toggleCheck(btn.dataset.chkId, Number(btn.dataset.num)));
    });
    rootEl.querySelectorAll("[data-memo-toggle]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const box = document.getElementById(`memo-box-${btn.dataset.memoToggle}`);
        if (box) box.classList.toggle("hidden");
      });
    });
    rootEl.querySelectorAll("[data-memo-input]").forEach((ta) => {
      ta.addEventListener("input", () => {
        const val = ta.value.trim();
        if (val) saved.memos[ta.dataset.memoInput] = val;
        else delete saved.memos[ta.dataset.memoInput];
        saveState();
      });
    });
    rootEl.querySelectorAll("[data-peek-id]").forEach((btn) => {
      btn.addEventListener("click", () => openPeek(findItemById(btn.dataset.peekId)));
    });
    rootEl.querySelectorAll("[data-qtoggle]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const list = document.getElementById(btn.dataset.qtoggle);
        if (!list) return;
        const hidden = list.classList.toggle("hidden");
        const chev = btn.querySelector(".q-chevron");
        if (chev) chev.textContent = hidden ? "▼ 펼치기" : "▲ 접기";
      });
    });
    rootEl.querySelectorAll(".blindable-mech, .blindable-answer, .blindable-title").forEach((el) => {
      el.addEventListener("click", () => el.classList.toggle("revealed"));
    });
  }

  function render() {
    renderSidebar();
    const items = filterAndSort(getBaseList());
    const tabNames = {
      integrated: "🔗 약리·약물 통합관",
      pharmacology: "💊 약물학 개념관",
      km_herbs: "🌿 한방약리 약재·개념관",
      preventive: "🛡️ 예방약학 개념관",
      checked: "🔖 체크 1·2·3 모아보기",
    };
    $("currentViewHeading").textContent =
      `${tabNames[currentTab] || ""} › ${currentCat === "ALL" ? "전체" : currentCat} (${items.length}개)`;

    const container = $("cardsContainer");
    // Use 2-column grid for compact herb cards when viewing km_herbs!
    container.classList.toggle("herb-grid-mode", currentTab === "km_herbs");

    if (!items.length) {
      container.innerHTML = `<div class="empty-state">조건에 맞는 항목이 없습니다. 검색어나 필터를 초기화해 보세요.</div>`;
      return;
    }
    container.innerHTML = items.map((item) => renderCard(item, false)).join("");
    bindCardEvents(container);
  }

  function openPeek(item, contextBanner = "") {
    if (!item) return;
    peekHistory.push({ item, contextBanner });
    drawPeek(item, contextBanner);
  }

  function drawPeek(item, contextBanner) {
    $("peekDrawer").classList.remove("hidden");
    $("peekBackBtn").classList.toggle("hidden", peekHistory.length <= 1);
    const badgeMap = {
      integrated: "🔗 통합관 연결",
      pharm: "💊 약물학 연결",
      km: "🌿 한방약리 연결",
      prev: "🛡️ 예방약학 연결",
    };
    $("peekTypeBadge").textContent = badgeMap[item.type] || "연결 카드";

    $("peekJumpBtn").onclick = () => {
      const targetTab =
        item.type === "integrated"
          ? "integrated"
          : item.type === "pharm"
          ? "pharmacology"
          : item.type === "km"
          ? "km_herbs"
          : "preventive";
      currentTab = targetTab;
      currentCat = "ALL";
      currentChkFilter = "all";
      currentQuery = "";
      $("globalSearch").value = "";
      $("clearSearch").classList.add("hidden");
      document.querySelectorAll(".tab-btn").forEach((b) => b.classList.toggle("active", b.dataset.tab === currentTab));
      document.querySelectorAll(".chk-filter-btn").forEach((b) => b.classList.toggle("active", b.dataset.chk === "all"));
      render();
      const card = document.getElementById(`card-${item.id}`);
      if (card) {
        card.scrollIntoView({ behavior: "smooth", block: "center" });
        card.classList.add("highlight-flash");
        setTimeout(() => card.classList.remove("highlight-flash"), 1800);
      }
    };

    const peekBody = $("peekBody");
    peekBody.innerHTML =
      (contextBanner ? `<div class="peek-context-banner">${escapeHtml(contextBanner)}</div>` : "") +
      renderCard(item, true);
    bindCardEvents(peekBody);
  }

  // Event bindings
  $("brandHome").addEventListener("click", () => {
    currentTab = "integrated";
    currentCat = "ALL";
    document.querySelectorAll(".tab-btn").forEach((b) => b.classList.toggle("active", b.dataset.tab === "integrated"));
    render();
  });

  document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      currentTab = btn.dataset.tab;
      currentCat = "ALL";
      allQsExpanded = false;
      render();
    });
  });

  document.querySelectorAll(".chk-filter-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".chk-filter-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      currentChkFilter = btn.dataset.chk;
      render();
    });
  });

  $("globalSearch").addEventListener("input", (e) => {
    currentQuery = e.target.value.trim();
    $("clearSearch").classList.toggle("hidden", !currentQuery);
    render();
  });

  $("clearSearch").addEventListener("click", () => {
    $("globalSearch").value = "";
    currentQuery = "";
    $("clearSearch").classList.add("hidden");
    render();
  });

  $("sortSelect").addEventListener("change", (e) => {
    currentSort = e.target.value;
    render();
  });

  $("toggleAllQsBtn").addEventListener("click", () => {
    allQsExpanded = !allQsExpanded;
    render();
  });

  $("toggleSidebarBtn").addEventListener("click", () => {
    const sb = $("categorySidebar");
    sb.classList.toggle("collapsed");
    $("toggleSidebarBtn").textContent = sb.classList.contains("collapsed") ? "▶" : "◀";
  });

  $("peekCloseBtn").addEventListener("click", () => {
    $("peekDrawer").classList.add("hidden");
    peekHistory = [];
  });

  $("peekBackBtn").addEventListener("click", () => {
    peekHistory.pop();
    const prev = peekHistory[peekHistory.length - 1];
    if (prev) drawPeek(prev.item, prev.contextBanner);
  });

  $("toggleBlindMech").addEventListener("click", (e) => {
    document.body.classList.toggle("blind-mech");
    e.currentTarget.classList.toggle("active");
  });
  $("toggleBlindAnswer").addEventListener("click", (e) => {
    document.body.classList.toggle("blind-answer");
    e.currentTarget.classList.toggle("active");
  });
  $("toggleBlindTitle").addEventListener("click", (e) => {
    document.body.classList.toggle("blind-title");
    e.currentTarget.classList.toggle("active");
  });

  // Label modal
  $("editCheckLabelsBtn").addEventListener("click", () => {
    $("inputLabel1").value = saved.labels[1];
    $("inputLabel2").value = saved.labels[2];
    $("inputLabel3").value = saved.labels[3];
    $("labelModal").classList.remove("hidden");
  });
  $("closeLabelModal").addEventListener("click", () => $("labelModal").classList.add("hidden"));
  $("saveLabelsBtn").addEventListener("click", () => {
    saved.labels[1] = $("inputLabel1").value.trim() || "체크 1";
    saved.labels[2] = $("inputLabel2").value.trim() || "체크 2";
    saved.labels[3] = $("inputLabel3").value.trim() || "체크 3";
    saveState();
    $("labelModal").classList.add("hidden");
    render();
  });
  $("resetLabelsBtn").addEventListener("click", () => {
    saved.labels = { ...defaultState.labels };
    saveState();
    $("labelModal").classList.add("hidden");
    render();
  });

  // Backup Export / Import
  $("exportStateBtn").addEventListener("click", () => {
    const blob = new Blob([JSON.stringify(saved, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "pharma_master_note_backup.json";
    a.click();
  });
  $("importStateInput").addEventListener("change", (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(reader.result);
        saved = { ...defaultState, ...parsed };
        saveState();
        render();
      } catch {
        alert("올바른 JSON 백업 파일이 아닙니다.");
      }
    };
    reader.readAsText(file);
  });

  // Shortcuts: Cmd+K / Esc
  document.addEventListener("keydown", (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
      e.preventDefault();
      $("globalSearch").focus();
    } else if (e.key === "Escape") {
      $("peekDrawer").classList.add("hidden");
      $("labelModal").classList.add("hidden");
    }
  });

  updateCounts();
  render();
})();
