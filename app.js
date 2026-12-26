(() => {
  const DATA = window.MASTER_DATA || {
    integrated: [],
    pharmacology: [],
    km_herbs: [],
    preventive: [],
    test_methods: [],
    meta: {},
  };
  const STORAGE_KEY = "pharma_master_note_state_v1";

  const defaultState = {
    checks: {},
    memos: {},
    qChecks: {},
    qMemos: {},
    highlights: {},
    labels: { 1: "체크 1", 2: "체크 2", 3: "체크 3" },
  };

  let saved = loadState();
  let currentTab = "integrated";
  let currentCat = "ALL";
  let currentChkFilter = "all";
  let currentHlFilter = "all";
  let currentQuery = "";
  let currentSort = "order";
  let allQsExpanded = false;
  let peekHistory = [];

  const $ = (id) => document.getElementById(id);

  // Build fast ID -> item index
  const ITEM_MAP = new Map();
  function indexItems() {
    [...DATA.integrated, ...DATA.pharmacology, ...DATA.km_herbs, ...DATA.preventive, ...(DATA.test_methods || [])].forEach((item) => {
      ITEM_MAP.set(item.id, item);
    });
  }
  indexItems();

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return structuredClone(defaultState);
      const parsed = JSON.parse(raw);
      const rawHl = parsed.highlights || {};
      const cleanHl = {};
      for (const [k, arr] of Object.entries(rawHl)) {
        const valid = (arr || []).filter((h) => h && typeof h.text === "string" && h.text.trim().length > 0);
        if (valid.length) cleanHl[k] = valid;
      }
      return {
        checks: parsed.checks || {},
        memos: parsed.memos || {},
        qChecks: parsed.qChecks || {},
        qMemos: parsed.qMemos || {},
        highlights: cleanHl,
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
    return [...DATA.integrated, ...DATA.pharmacology, ...DATA.km_herbs, ...DATA.preventive, ...(DATA.test_methods || [])];
  }

  function findItemById(id) {
    return ITEM_MAP.get(id);
  }

  function getChecks(id) {
    return saved.checks[id] || [];
  }

  function getQChecks(qid) {
    return (saved.qChecks && saved.qChecks[qid]) || [];
  }

  function itemHasAnyQCheck(item, targetNum = null) {
    const qs = item.questions || [];
    for (const q of qs) {
      const arr = getQChecks(q.qid);
      if (targetNum === null && arr.length > 0) return true;
      if (targetNum !== null && arr.includes(targetNum)) return true;
    }
    return false;
  }

  function toggleQCheck(qid, num) {
    if (!saved.qChecks) saved.qChecks = {};
    const arr = new Set(getQChecks(qid));
    if (arr.has(num)) arr.delete(num);
    else arr.add(num);
    saved.qChecks[qid] = [...arr].sort();
    if (saved.qChecks[qid].length === 0) delete saved.qChecks[qid];
    saveState();
    // Update all matching q-chk-btn in DOM in-place without closing accordions!
    const next = getQChecks(qid);
    document.querySelectorAll(`.q-chk-btn[data-qchk-id="${CSS.escape(qid)}"]`).forEach((btn) => {
      btn.classList.toggle("checked", next.includes(Number(btn.dataset.num)));
    });
  }

  function getHighlightColors(id) {
    const arr = (saved.highlights && saved.highlights[id]) || [];
    return new Set(arr.map((h) => h.color));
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

  // Split string by delimiters only at top-level (outside parentheses)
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

  // Format dense text into clean, easy-to-read indented bullet list (no noisy boxes/badges)
  function formatReadableList(text) {
    if (!text) return "";
    // Split major sections by ". " or " / " outside parentheses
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
      } else if (depth === 0 && text.slice(i, i + 3) === " / ") {
        if (cur.trim()) sections.push(cur.trim());
        cur = "";
        i += 2;
      } else {
        cur += ch;
      }
    }
    if (cur.trim()) sections.push(cur.trim());

    return sections
      .map((sec) => {
        let heading = "";
        let body = sec;
        const cIdx = sec.indexOf(":");
        const pIdx = sec.indexOf("(");
        if (cIdx > 0 && cIdx < 20 && (pIdx === -1 || cIdx < pIdx)) {
          heading = sec.slice(0, cIdx).trim();
          body = sec.slice(cIdx + 1).trim();
        }
        const items = splitTopLevel(body, [",", ";"]);
        const liHtml = items
          .map((raw) => {
            const t = raw.replace(/\.$/, "").trim();
            const m = t.match(/^([^(]{1,40}?)\s*\((.+)\)(.*)$/);
            if (m) {
              const term = m[1].trim();
              const inner = m[2].trim();
              const tail = m[3].trim();
              const subParts = splitTopLevel(inner, [",", ";"]);
              if (subParts.length >= 2) {
                return `<li><strong class="clean-term">${escapeHtml(term)}</strong>${tail ? " " + escapeHtml(tail) : ""}<ul class="clean-sublist">${subParts
                  .map((sp) => `<li>${escapeHtml(sp)}</li>`)
                  .join("")}</ul></li>`;
              }
              return `<li><strong class="clean-term">${escapeHtml(term)}</strong><span class="clean-inline-desc"> — ${escapeHtml(inner)}${tail ? " " + escapeHtml(tail) : ""}</span></li>`;
            }
            return `<li>${escapeHtml(t)}</li>`;
          })
          .join("");

        return `${heading ? `<div class="clean-sec-heading">${escapeHtml(heading)}</div>` : ""}<ul class="clean-list">${liHtml}</ul>`;
      })
      .join("");
  }

  function formatQuestionHtml(html) {
    let s = String(html || "").trim();
    s = s.replace(/\s*([①②③④⑤])\s*/g, "<br>$1 ");
    s = s.replace(/^(<br\s*\/?>)+/i, "");
    return s;
  }

  function updateCounts() {
    $("countIntegrated").textContent = DATA.integrated.length;
    $("countPharm").textContent = DATA.pharmacology.length;
    $("countKm").textContent = DATA.km_herbs.length;
    $("countPrev").textContent = DATA.preventive.length;
    if ($("countTests")) $("countTests").textContent = (DATA.test_methods || []).length;

    let c1 = 0, c2 = 0, c3 = 0, any = 0;
    for (const item of getAllItems()) {
      const arr = getChecks(item.id);
      const has1 = arr.includes(1) || itemHasAnyQCheck(item, 1);
      const has2 = arr.includes(2) || itemHasAnyQCheck(item, 2);
      const has3 = arr.includes(3) || itemHasAnyQCheck(item, 3);
      if (has1 || has2 || has3) any++;
      if (has1) c1++;
      if (has2) c2++;
      if (has3) c3++;
    }
    $("countChecked").textContent = any;
    $("filterCnt1").textContent = c1;
    $("filterCnt2").textContent = c2;
    $("filterCnt3").textContent = c3;

    let hlAny = 0, h1 = 0, h2 = 0, h3 = 0;
    for (const [id, arr] of Object.entries(saved.highlights || {})) {
      if (!arr || !arr.length) continue;
      hlAny++;
      const cols = new Set(arr.map((h) => h.color));
      if (cols.has(1)) h1++;
      if (cols.has(2)) h2++;
      if (cols.has(3)) h3++;
    }
    if ($("countHighlighted")) $("countHighlighted").textContent = hlAny;
    if ($("hlFilterCnt1")) $("hlFilterCnt1").textContent = h1;
    if ($("hlFilterCnt2")) $("hlFilterCnt2").textContent = h2;
    if ($("hlFilterCnt3")) $("hlFilterCnt3").textContent = h3;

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
    if (currentTab === "test_methods") return DATA.test_methods || [];
    if (currentTab === "checked") {
      return getAllItems().filter((x) => getChecks(x.id).length > 0 || itemHasAnyQCheck(x));
    }
    if (currentTab === "highlighted") return getAllItems().filter((x) => getHighlightColors(x.id).size > 0);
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
      if (currentChkFilter === "1" && !chks.includes(1) && !itemHasAnyQCheck(item, 1)) return false;
      if (currentChkFilter === "2" && !chks.includes(2) && !itemHasAnyQCheck(item, 2)) return false;
      if (currentChkFilter === "3" && !chks.includes(3) && !itemHasAnyQCheck(item, 3)) return false;
      if (currentChkFilter === "any" && chks.length === 0 && !itemHasAnyQCheck(item)) return false;
      if (currentChkFilter === "none" && (chks.length > 0 || itemHasAnyQCheck(item))) return false;

      if (currentHlFilter !== "all") {
        const hCols = getHighlightColors(item.id);
        if (!hCols.has(Number(currentHlFilter))) return false;
      }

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
      { key: "pharm", label: "💊 약물학 연결", cls: "chip-pharm" },
      { key: "km", label: "🌿 한방약리 연결", cls: "chip-km" },
      { key: "prev", label: "🛡️ 예방약학 연결", cls: "chip-prev" },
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
                  const shortName = target.name.length > 34 ? target.name.slice(0, 34) + "…" : target.name;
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

    // If global search matches inside questions, auto-expand & filter relevant questions when many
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
    const subjCounts = { pharm: 0, km: 0, prev: 0 };
    let checkedQCount = 0;
    filteredQs.forEach((q) => {
      if (q.subj && subjCounts[q.subj] !== undefined) subjCounts[q.subj]++;
      if (getQChecks(q.qid).length > 0) checkedQCount++;
    });
    const hasMultiSubj = Object.values(subjCounts).filter((v) => v > 0).length >= 2;
    const subjBadge = (s) =>
      s === "pharm"
        ? '<span class="q-subj-badge q-subj-pharm">💊 약물학</span>'
        : s === "km"
        ? '<span class="q-subj-badge q-subj-km">🌿 한방약리</span>'
        : s === "prev"
        ? '<span class="q-subj-badge q-subj-prev">🛡️ 예방약학</span>'
        : "";

    const filterBarHtml = `
      <div class="q-subfilter-bar" data-qfilter-target="${escapeHtml(qListId)}">
        <button class="q-sf-btn active" data-qsf="all">전체 (${filteredQs.length})</button>
        ${hasMultiSubj && subjCounts.pharm ? `<button class="q-sf-btn" data-qsf="pharm">💊 약물학 (${subjCounts.pharm})</button>` : ""}
        ${hasMultiSubj && subjCounts.km ? `<button class="q-sf-btn" data-qsf="km">🌿 한방약리 (${subjCounts.km})</button>` : ""}
        ${hasMultiSubj && subjCounts.prev ? `<button class="q-sf-btn" data-qsf="prev">🛡️ 예방약학 (${subjCounts.prev})</button>` : ""}
        <button class="q-sf-btn" data-qsf="checked">🔖 체크한 문제만</button>
      </div>`;

    return `
      <div class="qbank-section">
        <button class="qbank-toggle" data-qtoggle="${escapeHtml(qListId)}">
          <span>📝 관련 기출 · 내신 문항 (${filteredQs.length}${filteredQs.length !== qs.length ? ` / 전체 ${qs.length}` : ""}문항${checkedQCount ? ` · 체크 ${checkedQCount}` : ""})</span>
          <span class="q-chevron">${autoOpen ? "▲ 접기" : "▼ 펼치기"}</span>
        </button>
        <div class="qbank-list ${autoOpen ? "" : "hidden"}" id="${escapeHtml(qListId)}">
          ${filterBarHtml}
          ${filteredQs
            .map((q, i) => {
              const qid = q.qid || `${item.id}-q${i}`;
              const qchks = getQChecks(qid);
              const qmemo = (saved.qMemos && saved.qMemos[qid]) || "";
              const qmemoDomId = `qm-${isPeek ? "p-" : ""}${item.id}-${qid}`;
              return `
            <div class="q-item" data-qsubj="${escapeHtml(q.subj || "")}" data-qid="${escapeHtml(qid)}">
              <div class="q-item-header">
                <div class="q-item-meta">
                  <strong class="q-num-badge">Q${i + 1}</strong>
                  ${subjBadge(q.subj)}
                </div>
                <div class="q-item-actions">
                  ${[1, 2, 3]
                    .map(
                      (n) => `
                    <button class="chk-btn q-chk-btn ${qchks.includes(n) ? "checked" : ""}"
                      data-qchk-id="${escapeHtml(qid)}"
                      data-num="${n}"
                      title="${escapeHtml(saved.labels[n])}">${n}</button>`
                    )
                    .join("")}
                </div>
              </div>
              <div class="q-front">${formatQuestionHtml(q.q)}</div>
              <div class="q-back blindable-answer">
                <div><strong>정답/해설:</strong> ${q.a}${q.ansLabel ? ` <span class="q-ans-label">(${escapeHtml(q.ansLabel)})</span>` : ""}</div>
                ${q.exp ? `<div class="q-concept-exp">📖 <strong>개념서 해설:</strong> ${escapeHtml(q.exp)}</div>` : ""}
              </div>
              <div class="q-memo-box" id="${escapeHtml(qmemoDomId)}">
                <div class="memo-field-label">📝 문제 메모</div>
                <textarea class="q-memo-textarea" data-qmemo-input="${escapeHtml(qid)}" placeholder="이 문제의 풀이 포인트, 오답 이유, 나만의 암기 메모를 자유롭게 적어두세요...">${escapeHtml(qmemo)}</textarea>
              </div>
            </div>`;
            })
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
        : item.type === "test"
        ? "badge-test"
        : "badge-prev";

    let bodyHtml = "";

    if (item.type === "integrated") {
      if (item.diagram && item.diagram.svg) {
        bodyHtml += `
          <div class="diagram-box blindable-mech">
            <div class="diagram-title">📊 ${escapeHtml(item.diagram.title)}</div>
            <div class="diagram-svg-wrap">${item.diagram.svg}</div>
          </div>`;
      }
      if (item.summary) {
        bodyHtml += `<div class="summary-box">${escapeHtml(item.summary)}</div>`;
      }
      if (item.matrix && item.matrix.length) {
        const singleRow = item.matrix.length === 1;
        bodyHtml += `
          <div class="matrix-wrap blindable-mech">
            <table class="matrix-table ${singleRow ? "matrix-3col" : ""}">
              <thead>
                <tr>
                  ${singleRow ? "" : '<th class="col-axis">핵심 기전 축</th>'}
                  <th class="col-pharm">💊 약물학 (서양약물·기전)</th>
                  <th class="col-km">🌿 한방약리학 (약재·성분·기전)</th>
                  <th class="col-prev">🛡️ 예방약학 (독성·대사·건기식)</th>
                </tr>
              </thead>
              <tbody>
                ${item.matrix
                  .map(
                    (row) => `
                  <tr>
                    ${singleRow ? "" : `<td class="cell-axis">${escapeHtml(row.axis)}</td>`}
                    <td>${formatReadableList(row.pharm)}</td>
                    <td>${formatReadableList(row.km)}</td>
                    <td>${formatReadableList(row.prev)}</td>
                  </tr>`
                  )
                  .join("")}
              </tbody>
            </table>
          </div>`;
      }
      if (item.warnings && item.warnings.length) {
        bodyHtml += `
          <div class="warning-box">
            <div class="warning-box-title">⚠️ 시험 빈출 교차 포인트 & 상호작용 경고</div>
            ${item.warnings.map((w) => `<div class="warning-item">${escapeHtml(w)}</div>`).join("")}
          </div>`;
      }
      if (item.mnemonic) {
        bodyHtml += `<div class="mnemonic-box blindable-answer">💡 통합 암기 팁: ${escapeHtml(item.mnemonic)}</div>`;
      }
    } else if (item.type === "km") {
      if (item.diagram && item.diagram.svg) {
        bodyHtml += `
          <div class="diagram-box blindable-mech">
            <div class="diagram-title">📊 ${escapeHtml(item.diagram.title)}</div>
            <div class="diagram-svg-wrap">${item.diagram.svg}</div>
          </div>`;
      }
      if (item.constituents) {
        bodyHtml += `<div class="constituent-bar blindable-mech">🧪 주성분 · 키워드: ${escapeHtml(item.constituents)}</div>`;
      }
      if (item.mechanisms && item.mechanisms.length) {
        const mTags = item.mechTags || [];
        bodyHtml += `
          <ul class="mech-list blindable-mech">
            ${item.mechanisms
              .map((m, idx) => {
                const tags = mTags[idx] || [];
                const tagHtml = tags
                  .map((t) => `<span class="eff-pill eff-sm eff-${escapeHtml(t.tone)}">${escapeHtml(t.label)}</span>`)
                  .join("");
                return `<li>${tagHtml ? `<span class="mech-tag-wrap">${tagHtml}</span>` : ""}${escapeHtml(m)}</li>`;
              })
              .join("")}
          </ul>`;
      }
    } else {
      if (item.diagram && item.diagram.svg) {
        bodyHtml += `
          <div class="diagram-box blindable-mech">
            <div class="diagram-title">📊 ${escapeHtml(item.diagram.title)}</div>
            <div class="diagram-svg-wrap">${item.diagram.svg}</div>
          </div>`;
      }
      bodyHtml += `<div class="summary-box blindable-mech">${formatReadableList(item.summary)}</div>`;
      if (item.mnemonics && item.mnemonics.length) {
        const hdr = item.type === "prev" ? "💡 시험 핵심 정리 & 검수된 암기법" : "💡 핵심 약물 정리 & 내 암기법";
        bodyHtml += `
          <div class="pharm-mnem-box">
            <div class="pharm-mnem-header">${hdr} (${item.mnemonics.length})</div>
            <ul class="pharm-mnem-list">
              ${item.mnemonics
                .map((m) => {
                  const tagHtml = (m.tags || [])
                    .map((t) => `<span class="eff-pill eff-sm eff-${escapeHtml(t.tone)}">${escapeHtml(t.label)}</span>`)
                    .join("");
                  return `
                <li>
                  <div class="pm-line">
                    ${tagHtml ? `<span class="mech-tag-wrap">${tagHtml}</span>` : ""}
                    <strong class="pm-drug">${escapeHtml(m.drug)}</strong>
                    <span class="pm-note">— ${escapeHtml(m.note)}</span>
                  </div>
                  ${m.tip ? `<div class="pm-tip blindable-answer">💡 ${escapeHtml(m.tip)}</div>` : ""}
                </li>`;
                })
                .join("")}
            </ul>
          </div>`;
      }
    }

    bodyHtml += renderCrossLinks(item.links);
    bodyHtml += renderQuestionsAccordion(item, isPeek);

    const effectsHtml =
      item.effects && item.effects.length
        ? `<div class="effect-bar">
            <span class="effect-bar-label">🎯 신체 작용:</span>
            ${item.effects
              .map((ef) => `<span class="eff-pill eff-${escapeHtml(ef.tone)}">${escapeHtml(ef.label)}</span>`)
              .join("")}
          </div>`
        : "";

    return `
      <article class="concept-card ${typeClass}" id="${isPeek ? "peek-" : ""}card-${escapeHtml(item.id)}" data-item-id="${escapeHtml(item.id)}">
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
          </div>
        </div>
        ${effectsHtml}
        ${bodyHtml}
        <div class="memo-box" id="memo-box-${isPeek ? "peek-" : ""}${escapeHtml(item.id)}">
          <div class="memo-field-label">📝 내 메모</div>
          <textarea class="memo-textarea" data-memo-input="${escapeHtml(item.id)}" placeholder="이 카드의 핵심 요약이나 나만의 암기법·메모를 자유롭게 적어두세요...">${escapeHtml(memo)}</textarea>
        </div>
      </article>`;
  }

  function bindCardEvents(rootEl) {
    rootEl.querySelectorAll(".chk-btn:not(.q-chk-btn)").forEach((btn) => {
      btn.addEventListener("click", () => toggleCheck(btn.dataset.chkId, Number(btn.dataset.num)));
    });
    rootEl.querySelectorAll(".q-chk-btn").forEach((btn) => {
      btn.addEventListener("click", () => toggleQCheck(btn.dataset.qchkId, Number(btn.dataset.num)));
    });
    rootEl.querySelectorAll("[data-qmemo-toggle]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const box = document.getElementById(btn.dataset.qmemoToggle);
        if (box) {
          box.classList.toggle("hidden");
          if (!box.classList.contains("hidden")) {
            const ta = box.querySelector("textarea");
            if (ta) ta.focus();
          }
        }
      });
    });
    rootEl.querySelectorAll("[data-qmemo-input]").forEach((ta) => {
      ta.addEventListener("input", () => {
        const qid = ta.dataset.qmemoInput;
        const val = ta.value;
        if (!saved.qMemos) saved.qMemos = {};
        if (val.trim()) saved.qMemos[qid] = val;
        else delete saved.qMemos[qid];
        saveState();
        // Sync button badge and any duplicate textarea for same qid
        const hasVal = Boolean(val.trim());
        document.querySelectorAll(`[data-qmemo-input="${CSS.escape(qid)}"]`).forEach((other) => {
          if (other !== ta) other.value = val;
          const qItem = other.closest(".q-item");
          const btn = qItem && qItem.querySelector(".q-memo-toggle");
          if (btn) {
            btn.classList.toggle("has-memo", hasVal);
            btn.textContent = hasVal ? "📝 메모됨" : "📝 메모";
          }
        });
      });
    });
    rootEl.querySelectorAll(".q-subfilter-bar").forEach((bar) => {
      bar.querySelectorAll(".q-sf-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          bar.querySelectorAll(".q-sf-btn").forEach((b) => b.classList.remove("active"));
          btn.classList.add("active");
          const mode = btn.dataset.qsf;
          const listEl = document.getElementById(bar.dataset.qfilterTarget);
          if (!listEl) return;
          listEl.querySelectorAll(".q-item").forEach((qi) => {
            if (mode === "all") qi.classList.remove("hidden");
            else if (mode === "checked") qi.classList.toggle("hidden", getQChecks(qi.dataset.qid).length === 0);
            else qi.classList.toggle("hidden", qi.dataset.qsubj !== mode);
          });
        });
      });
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
      el.addEventListener("click", (e) => {
        if (e.target.closest("mark.hl")) return;
        const sel = window.getSelection();
        if (sel && !sel.isCollapsed) return;
        el.classList.toggle("revealed");
      });
    });

    // Apply saved highlights to every rendered card
    rootEl.querySelectorAll("article.concept-card[data-item-id]").forEach((cardEl) => {
      applyHighlightsToCard(cardEl, cardEl.dataset.itemId);
    });
    applySearchHighlights(rootEl, currentQuery);
  }

  function applySearchHighlights(rootEl, query) {
    if (!rootEl) return;
    rootEl.querySelectorAll("mark.search-hit").forEach((m) => {
      const parent = m.parentNode;
      if (!parent) return;
      while (m.firstChild) parent.insertBefore(m.firstChild, m);
      parent.removeChild(m);
      parent.normalize();
    });

    const q = (query || "").trim();
    if (!q) return;

    const tokens = Array.from(new Set(q.split(/\s+/).filter(Boolean)))
      .sort((a, b) => b.length - a.length);
    if (!tokens.length) return;

    const escaped = tokens.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    const regex = new RegExp(`(${escaped.join("|")})`, "gi");

    const walker = document.createTreeWalker(rootEl, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (!node.nodeValue || !node.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
        const p = node.parentElement;
        if (!p) return NodeFilter.FILTER_REJECT;
        if (p.closest("script, style, textarea, input, select, option, button, svg, mark.search-hit, .card-check-group, .memo-box")) {
          return NodeFilter.FILTER_REJECT;
        }
        return NodeFilter.FILTER_ACCEPT;
      }
    });

    const textNodes = [];
    let n;
    while ((n = walker.nextNode())) textNodes.push(n);

    for (const node of textNodes) {
      const val = node.nodeValue;
      regex.lastIndex = 0;
      if (!regex.test(val)) continue;
      regex.lastIndex = 0;

      const frag = document.createDocumentFragment();
      let lastIdx = 0;
      let match;
      while ((match = regex.exec(val)) !== null) {
        if (match.index > lastIdx) {
          frag.appendChild(document.createTextNode(val.slice(lastIdx, match.index)));
        }
        const mark = document.createElement("mark");
        mark.className = "search-hit";
        mark.textContent = match[0];
        frag.appendChild(mark);
        lastIdx = match.index + match[0].length;
        if (match[0].length === 0) break;
      }
      if (lastIdx < val.length) {
        frag.appendChild(document.createTextNode(val.slice(lastIdx)));
      }
      if (node.parentNode) {
        node.parentNode.replaceChild(frag, node);
      }
    }
  }

  // ---- Persistent 3-Color Highlighter Engine (Text-Anchored, Table-Safe) ----
  let activeHlEdit = null; // { itemId, hlId } when clicking an existing mark

  const STRUCTURAL_TAGS = new Set(["TABLE", "THEAD", "TBODY", "TFOOT", "TR", "UL", "OL", "SVG"]);

  function getHighlightableTextNodes(cardEl) {
    const nodes = [];
    const walker = document.createTreeWalker(cardEl, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (!node.nodeValue || !/\S/.test(node.nodeValue)) return NodeFilter.FILTER_REJECT;
        const p = node.parentElement;
        if (!p) return NodeFilter.FILTER_REJECT;
        if (STRUCTURAL_TAGS.has(p.tagName)) return NodeFilter.FILTER_REJECT;
        if (p.closest("button, textarea, input, select, svg, .card-check-group, .cross-links-box")) {
          return NodeFilter.FILTER_REJECT;
        }
        return NodeFilter.FILTER_ACCEPT;
      },
    });
    let n;
    while ((n = walker.nextNode())) nodes.push(n);
    return nodes;
  }

  function getCardFullTextAndNodes(cardEl) {
    const nodes = getHighlightableTextNodes(cardEl);
    let full = "";
    const spans = [];
    for (const node of nodes) {
      const s = full.length;
      full += node.nodeValue;
      spans.push({ node, start: s, end: full.length });
    }
    return { full, spans };
  }

  function getRangeSelectionAnchor(cardEl, range) {
    const { full, spans } = getCardFullTextAndNodes(cardEl);
    let start = -1;
    let end = -1;
    for (const sp of spans) {
      if (sp.node === range.startContainer) start = sp.start + range.startOffset;
      if (sp.node === range.endContainer) end = sp.start + range.endOffset;
    }
    if (start < 0 || end < 0) {
      for (const sp of spans) {
        if (range.intersectsNode(sp.node)) {
          const s = sp.node === range.startContainer ? range.startOffset : 0;
          const e = sp.node === range.endContainer ? range.endOffset : sp.node.nodeValue.length;
          if (start < 0) start = sp.start + s;
          end = sp.start + e;
        }
      }
    }
    if (start < 0 || end <= start) return null;
    const text = full.slice(start, end);
    if (!text.trim()) return null;
    const prefix = full.slice(Math.max(0, start - 18), start);
    const suffix = full.slice(end, Math.min(full.length, end + 18));
    return { start, end, text, prefix, suffix };
  }

  function resolveHighlightRange(full, hl) {
    // Only use text-anchored highlights so concept text updates never misalign marks
    if (!hl || !hl.text) return null;
    const target = hl.text;
    // 1) Exact match with prefix + target + suffix
    if (hl.prefix || hl.suffix) {
      const ctx = (hl.prefix || "") + target + (hl.suffix || "");
      const idx = full.indexOf(ctx);
      if (idx !== -1) {
        const s = idx + (hl.prefix || "").length;
        return { start: s, end: s + target.length };
      }
    }
    // 2) Prefix + target
    if (hl.prefix) {
      const ctx = hl.prefix + target;
      const idx = full.indexOf(ctx);
      if (idx !== -1) {
        const s = idx + hl.prefix.length;
        return { start: s, end: s + target.length };
      }
    }
    // 3) Fallback: nearest occurrence of exact text
    const idx = full.indexOf(target);
    if (idx !== -1) return { start: idx, end: idx + target.length };
    return null;
  }

  function applyHighlightsToCard(cardEl, itemId) {
    const list = (saved.highlights && saved.highlights[itemId]) || [];
    if (!list.length) return;

    // Clean out any legacy offset-only highlights (which had no .text and shifted after text edits)
    const validList = list.filter((h) => h && typeof h.text === "string" && h.text.trim().length > 0);
    if (validList.length !== list.length) {
      if (validList.length) saved.highlights[itemId] = validList;
      else delete saved.highlights[itemId];
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(saved)); } catch {}
    }
    if (!validList.length) return;

    for (const hl of validList) {
      const { full, spans } = getCardFullTextAndNodes(cardEl);
      const posRange = resolveHighlightRange(full, hl);
      if (!posRange) continue;

      for (const sp of spans) {
        if (sp.end <= posRange.start || sp.start >= posRange.end) continue;
        const node = sp.node;
        if (node.parentElement && node.parentElement.matches(`mark.hl[data-hl-id="${hl.id}"]`)) continue;

        const sliceStart = Math.max(0, posRange.start - sp.start);
        const sliceEnd = Math.min(node.nodeValue.length, posRange.end - sp.start);
        if (sliceEnd <= sliceStart) continue;

        const before = node.nodeValue.slice(0, sliceStart);
        const mid = node.nodeValue.slice(sliceStart, sliceEnd);
        const after = node.nodeValue.slice(sliceEnd);

        const frag = document.createDocumentFragment();
        if (before) frag.appendChild(document.createTextNode(before));
        const mark = document.createElement("mark");
        mark.className = `hl hl-${hl.color}`;
        mark.dataset.hlId = hl.id;
        mark.dataset.itemId = itemId;
        mark.textContent = mid;
        frag.appendChild(mark);
        if (after) frag.appendChild(document.createTextNode(after));

        node.parentNode.replaceChild(frag, node);
      }
    }
  }

  function hideHlToolbar() {
    $("hlToolbar").classList.add("hidden");
    $("hlRemoveBtn").classList.add("hidden");
    activeHlEdit = null;
  }

  function showHlToolbarAt(rect, showRemove = false) {
    const tb = $("hlToolbar");
    const x = Math.max(80, Math.min(window.innerWidth - 80, rect.left + rect.width / 2));
    const y = Math.max(54, rect.top);
    tb.style.left = `${x}px`;
    tb.style.top = `${y}px`;
    $("hlRemoveBtn").classList.toggle("hidden", !showRemove);
    tb.classList.remove("hidden");
  }

  function applyColorToCurrentSelection(colorNum) {
    if (activeHlEdit) {
      const arr = saved.highlights[activeHlEdit.itemId] || [];
      const found = arr.find((h) => h.id === activeHlEdit.hlId);
      if (found) {
        found.color = colorNum;
        saveState();
        refreshCardHighlights(activeHlEdit.itemId);
      }
      hideHlToolbar();
      return true;
    }

    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) return false;
    const range = sel.getRangeAt(0);
    const commonEl =
      range.commonAncestorContainer.nodeType === 1
        ? range.commonAncestorContainer
        : range.commonAncestorContainer.parentElement;
    const cardEl = commonEl && commonEl.closest("article.concept-card[data-item-id]");
    if (!cardEl) return false;

    const itemId = cardEl.dataset.itemId;
    const anchor = getRangeSelectionAnchor(cardEl, range);
    if (!anchor) return false;

    if (!saved.highlights[itemId]) saved.highlights[itemId] = [];
    saved.highlights[itemId] = saved.highlights[itemId].filter(
      (h) => h.text !== anchor.text || h.prefix !== anchor.prefix
    );
    saved.highlights[itemId].push({
      id: "h" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
      text: anchor.text,
      prefix: anchor.prefix,
      suffix: anchor.suffix,
      color: colorNum,
    });
    sel.removeAllRanges();
    saveState();
    refreshCardHighlights(itemId);
    hideHlToolbar();
    return true;
  }

  function removeActiveHighlight() {
    if (!activeHlEdit) return;
    const { itemId, hlId } = activeHlEdit;
    if (saved.highlights[itemId]) {
      saved.highlights[itemId] = saved.highlights[itemId].filter((h) => h.id !== hlId);
      if (!saved.highlights[itemId].length) delete saved.highlights[itemId];
      saveState();
      refreshCardHighlights(itemId);
    }
    hideHlToolbar();
  }

  function unwrapCardHighlights(cardEl) {
    cardEl.querySelectorAll("mark.hl").forEach((mark) => {
      const parent = mark.parentNode;
      while (mark.firstChild) parent.insertBefore(mark.firstChild, mark);
      parent.removeChild(mark);
      parent.normalize();
    });
  }

  function refreshCardHighlights(itemId) {
    document.querySelectorAll(`article.concept-card[data-item-id="${CSS.escape(itemId)}"]`).forEach((cardEl) => {
      unwrapCardHighlights(cardEl);
      applyHighlightsToCard(cardEl, itemId);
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
      test_methods: "🧪 시험법 총정리",
      checked: "🔖 체크 1·2·3 모아보기",
      highlighted: "🖍️ 형광펜 모아보기",
    };
    $("currentViewHeading").textContent =
      `${tabNames[currentTab] || ""} › ${currentCat === "ALL" ? "전체" : currentCat} (${items.length}개)`;

    const container = $("cardsContainer");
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
      test: "🧪 시험법 연결",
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
          : item.type === "test"
          ? "test_methods"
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

  document.querySelectorAll(".hl-filter-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const target = btn.dataset.hlFilter;
      if (currentHlFilter === target) {
        currentHlFilter = "all";
        btn.classList.remove("active");
      } else {
        currentHlFilter = target;
        document.querySelectorAll(".hl-filter-btn").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
      }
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

  // Highlighter toolbar & mouse/click events
  document.querySelectorAll(".hl-swatch").forEach((btn) => {
    btn.addEventListener("mousedown", (e) => e.preventDefault());
    btn.addEventListener("click", () => applyColorToCurrentSelection(Number(btn.dataset.hlColor)));
  });

  $("hlRemoveBtn").addEventListener("mousedown", (e) => e.preventDefault());
  $("hlRemoveBtn").addEventListener("click", removeActiveHighlight);

  document.addEventListener("mouseup", (e) => {
    if (e.target.closest("#hlToolbar")) return;
    // Slight delay so selection finalizes
    setTimeout(() => {
      const sel = window.getSelection();
      if (sel && !sel.isCollapsed && sel.rangeCount > 0) {
        const range = sel.getRangeAt(0);
        const commonEl =
          range.commonAncestorContainer.nodeType === 1
            ? range.commonAncestorContainer
            : range.commonAncestorContainer.parentElement;
        if (commonEl && commonEl.closest("article.concept-card[data-item-id]")) {
          activeHlEdit = null;
          const rect = range.getBoundingClientRect();
          if (rect.width > 0 || rect.height > 0) {
            showHlToolbarAt(rect, false);
            return;
          }
        }
      }
      // If clicked on an existing highlight mark without dragging, show edit/remove toolbar
      const mark = e.target.closest && e.target.closest("mark.hl[data-hl-id]");
      if (mark) {
        activeHlEdit = { itemId: mark.dataset.itemId, hlId: mark.dataset.hlId };
        showHlToolbarAt(mark.getBoundingClientRect(), true);
        return;
      }
      hideHlToolbar();
    }, 10);
  });

  $("contentArea").addEventListener("scroll", hideHlToolbar);

  // Shortcuts: Cmd+K / Esc / Highlighter 1,2,3 (or Option/Cmd + 1,2,3)
  document.addEventListener("keydown", (e) => {
    const tag = (document.activeElement && document.activeElement.tagName || "").toLowerCase();
    const isTyping = tag === "input" || tag === "textarea" || tag === "select";

    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
      e.preventDefault();
      $("globalSearch").focus();
      return;
    }
    if (e.key === "Escape") {
      hideHlToolbar();
      $("peekDrawer").classList.add("hidden");
      $("labelModal").classList.add("hidden");
      return;
    }
    if (isTyping) return;

    // Highlighter shortcuts: 1 / 2 / 3 (plain, Alt/Option+1/2/3, or Cmd/Ctrl+1/2/3)
    const digitMap = { Digit1: 1, Digit2: 2, Digit3: 3 };
    const colorNum = digitMap[e.code];
    if (colorNum) {
      const sel = window.getSelection();
      const hasSel = sel && !sel.isCollapsed && sel.rangeCount > 0;
      if (hasSel || activeHlEdit) {
        e.preventDefault();
        applyColorToCurrentSelection(colorNum);
        return;
      }
    }
    if ((e.key === "Backspace" || e.key === "Delete") && activeHlEdit) {
      e.preventDefault();
      removeActiveHighlight();
    }
  });

  // ===== View & Scroll Persistence (separate key so saved user data is untouched) =====
  const VIEW_STORAGE_KEY = "pharma_master_note_view_v1";
  let viewSaveTimer = null;

  function saveViewState() {
    try {
      const contentEl = $("contentArea");
      const sidebarEl = document.querySelector(".sidebar, #sidebar");
      localStorage.setItem(VIEW_STORAGE_KEY, JSON.stringify({
        currentTab,
        currentCat,
        currentChkFilter,
        currentQuery,
        currentSort,
        contentScroll: contentEl ? contentEl.scrollTop : 0,
        winScroll: window.scrollY || 0,
        sidebarScroll: sidebarEl ? sidebarEl.scrollTop : 0
      }));
    } catch (e) {}
  }

  function scheduleSaveViewState() {
    clearTimeout(viewSaveTimer);
    viewSaveTimer = setTimeout(saveViewState, 150);
  }

  function restoreViewState() {
    try {
      const raw = localStorage.getItem(VIEW_STORAGE_KEY);
      if (!raw) return null;
      const sv = JSON.parse(raw);
      if (typeof sv.currentTab === "string" && sv.currentTab) currentTab = sv.currentTab;
      if (typeof sv.currentCat === "string" && sv.currentCat) currentCat = sv.currentCat;
      if (typeof sv.currentChkFilter === "string" && sv.currentChkFilter) currentChkFilter = sv.currentChkFilter;
      if (typeof sv.currentQuery === "string") currentQuery = sv.currentQuery;
      if (typeof sv.currentSort === "string" && sv.currentSort) currentSort = sv.currentSort;

      document.querySelectorAll(".tab-btn").forEach((b) =>
        b.classList.toggle("active", b.dataset.tab === currentTab)
      );
      document.querySelectorAll(".chk-filter-btn").forEach((b) =>
        b.classList.toggle("active", b.dataset.chk === currentChkFilter)
      );
      if ($("globalSearch")) $("globalSearch").value = currentQuery || "";
      if ($("sortSelect")) $("sortSelect").value = currentSort || "order";
      return sv;
    } catch (e) {
      return null;
    }
  }

  const restoredView = restoreViewState();
  updateCounts();
  render();

  if (restoredView) {
    const applySavedScroll = () => {
      const contentEl = $("contentArea");
      const sidebarEl = document.querySelector(".sidebar, #sidebar");
      if (contentEl && typeof restoredView.contentScroll === "number") {
        contentEl.scrollTop = restoredView.contentScroll;
      }
      if (sidebarEl && typeof restoredView.sidebarScroll === "number") {
        sidebarEl.scrollTop = restoredView.sidebarScroll;
      }
      if (typeof restoredView.winScroll === "number" && restoredView.winScroll > 0) {
        window.scrollTo(0, restoredView.winScroll);
      }
    };
    requestAnimationFrame(() => {
      applySavedScroll();
      setTimeout(applySavedScroll, 100);
    });
  }

  if ($("contentArea")) $("contentArea").addEventListener("scroll", scheduleSaveViewState, { passive: true });
  const sidebarForPersist = document.querySelector(".sidebar, #sidebar");
  if (sidebarForPersist) sidebarForPersist.addEventListener("scroll", scheduleSaveViewState, { passive: true });
  window.addEventListener("scroll", scheduleSaveViewState, { passive: true });
  document.addEventListener("click", scheduleSaveViewState, { passive: true });
  document.addEventListener("input", scheduleSaveViewState, { passive: true });
  document.addEventListener("change", scheduleSaveViewState, { passive: true });
  window.addEventListener("beforeunload", saveViewState);
  window.addEventListener("pagehide", saveViewState);
})();
