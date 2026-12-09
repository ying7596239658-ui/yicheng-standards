"use strict";
const field = $("#query"),
  hints = $("#hints");
let debounce,
  hintRequest = 0,
  selected = -1;
function hideHints() {
  clearTimeout(debounce);
  ++hintRequest;
  hints.hidden = true;
  field.setAttribute("aria-expanded", "false");
  field.removeAttribute("aria-activedescendant");
  selected = -1;
}
const historyKey = "yicheng.recentSearches";
function recentSearches() {
  try {
    const terms = JSON.parse(localStorage.getItem(historyKey));
    return Array.isArray(terms) ? terms.filter(t => typeof t === "string" && t.trim()).slice(0, 5) : [];
  } catch {
    return [];
  }
}
function submitSearch() {
  const term = field.value.trim();
  if (term) {
    const terms = recentSearches().filter(t => t.toLowerCase() !== term.toLowerCase());
    try {
      localStorage.setItem(historyKey, JSON.stringify([term, ...terms].slice(0, 5)));
    } catch {
      // Search remains available when browser storage is disabled.
    }
  }
  hideHints();
  render(true);
}
function chooseHint(d) {
  field.value = d.code || d.title;
  submitSearch();
  showDoc(d);
}
function displayHints(items, historyMode = false) {
  hints.replaceChildren();
  selected = -1;
  field.removeAttribute("aria-activedescendant");
  hints.setAttribute("aria-label", historyMode ? "最近搜索" : "匹配的规范");
  if (historyMode) hints.append(el("p", "最近搜索", "hint-info"));
  items.forEach((d, i) => {
    const option = el("button", null, "hint");
    option.type = "button";
    option.id = "hint-" + i;
    option.setAttribute("role", "option");
    option.tabIndex = -1;
    if (historyMode) option.append(el("span", d));
    else option.append(
      el("b", d.code || d.kind),
      el("span", d.title),
      el("small", (d.reader || d.publicPdf) ? "全文" : "条目"),
    );
    option.onmousedown = (e) => e.preventDefault();
    option.onclick = () => {
      if (historyMode) {
        field.value = d;
        submitSearch();
      } else chooseHint(d);
    };
    hints.append(option);
  });
  if (!items.length)
    hints.append(el("p", "暂无候选，按 Enter 搜索官方目录。", "hint-info"));
  hints.hidden = false;
  field.setAttribute("aria-expanded", "true");
}
function requestHints() {
  hideHints();
  const q = field.value.trim();
  if (field !== document.activeElement) return;
  if (!q) {
    showRecentSearches();
    return;
  }
  const version = hintRequest;
  debounce = setTimeout(async () => {
    const params = new URLSearchParams({
      q,
      scope: $("#scope").value,
      verified: $("#verified").checked ? "1" : "0",
    });
    try {
      const local = await json("/api/suggest?" + params);
      if (version !== hintRequest) return;
      if (local.rows.length) {
        displayHints(local.rows);
        return;
      }
      const remote = await json("/api/search?" + params);
      if (version === hintRequest) displayHints(remote.rows.slice(0, 6));
    } catch {
      if (version === hintRequest) displayHints([]);
    }
  }, 140);
}
field.addEventListener("input", (e) => {
  if (!e.isComposing) requestHints();
});
field.addEventListener("compositionstart", hideHints);
field.addEventListener("compositionend", requestHints);
function showRecentSearches() {
  const terms = recentSearches();
  if (terms.length) {
    hideHints();
    displayHints(terms, true);
  } else if (field.value.trim()) requestHints();
}
field.addEventListener("focus", showRecentSearches);
field.addEventListener("click", () => {
  if (hints.hidden) showRecentSearches();
});
field.addEventListener("keydown", (e) => {
  if (e.isComposing || hints.hidden) return;
  const rows = [...hints.querySelectorAll(".hint")];
  if (e.key === "Escape") {
    e.preventDefault();
    hideHints();
    return;
  }
  if (e.key === "Enter" && selected >= 0) {
    e.preventDefault();
    rows[selected].click();
    return;
  }
  if (!rows.length || !["ArrowDown", "ArrowUp"].includes(e.key)) return;
  e.preventDefault();
  selected =
    (selected + (e.key === "ArrowDown" ? 1 : -1) + rows.length) % rows.length;
  rows.forEach((r, i) =>
    r.setAttribute("aria-selected", String(i === selected)),
  );
  field.setAttribute("aria-activedescendant", rows[selected].id);
});
document.addEventListener("pointerdown", (e) => {
  if (!e.target.closest(".search-wrap")) hideHints();
});
field.addEventListener("blur", () =>
  setTimeout(() => {
    if (!hints.contains(document.activeElement)) hideHints();
  }, 100),
);
