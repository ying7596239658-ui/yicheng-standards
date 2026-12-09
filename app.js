"use strict";
const $ = (selector) => document.querySelector(selector);
function el(tag, text, cls) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (cls) node.className = cls;
  return node;
}
function link(text, href, cls) {
  const a = el("a", text, cls);
  a.href = href;
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  return a;
}
const sources = [
  ["全国标准信息公共服务平台", "https://std.samr.gov.cn/"],
  ["国家标准全文公开系统", "https://openstd.samr.gov.cn/bzgk/std/"],
  [
    "住房城乡建设部标准公告",
    "https://www.mohurd.gov.cn/gongkai/fdzdgknr/bzgg/",
  ],
  ["食品安全国家标准数据检索平台", "https://sppt.cfsa.net.cn:8086/db"],
  ["生态环境部标准库", "https://www.mee.gov.cn/ywgz/fgbz/bz/"],
];
for (const [label, url] of sources) {
  const a = link(label, url, "source");
  a.append(el("span", "↗"));
  $("#links").append(a);
}
function button(text, callback, cls = "action") {
  const b = el("button", text, cls);
  b.onclick = callback;
  return b;
}
let currentSearch = 0,
  activeDocument = 0;

const catalogue = fetch("./catalogue.json").then(res => res.json());
async function json(url) {
  const api = new URL(url, "https://yicheng-standards.pages.dev");
  const params = api.searchParams;
  const term = params.get("q")?.trim() || "";
  const normalize = s => s.normalize("NFKC").toLowerCase().replace(/[\s—－-]/g, "");
  const isCatalogue = ["/api/search", "/api/suggest"].includes(api.pathname);
  const eligible = isCatalogue && ["all", "engineering"].includes(params.get("scope") || "all")
    && params.get("verified") !== "1" && Number(params.get("page") || 1) === 1;
  const rows = eligible ? (await catalogue).filter(doc =>
    normalize(doc.code + doc.title).includes(normalize(term))) : [];
  if (eligible && !term && params.get("scope") === "all")
    return {rows:rows.filter(doc => doc.homeOrder).sort((a,b) => a.homeOrder-b.homeOrder),pages:1};
  if (api.pathname === "/api/suggest" && term && rows.length)
    return {rows:rows.slice(0,6)};
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30000);
  try {
    const response = await fetch(api, {signal:controller.signal});
    if (!response.ok) throw Error(response.status);
    const data = await response.json();
    for (const doc of data.rows || []) {
      if (doc.publicPdf) doc.publicPdf = doc.publicPdf.replace(/^\//, "");
    }
    return data;
  } catch (error) {
    if (!eligible || !rows.length) throw error;
    return {rows, pages:1, warning:"实时检索暂不可用，以下为本站收录的规范。"};
  } finally {clearTimeout(timeout);}
}
let localPreviewUrl;
function closeDoc() {
  $("dialog").close();
}
$("#close").onclick = closeDoc;
$("dialog").addEventListener("close", () => {
  activeDocument++;
  if(localPreviewUrl){URL.revokeObjectURL(localPreviewUrl);localPreviewUrl=null;}
  $("#viewer").replaceChildren();
});
function platformPreviews(doc) {
  const query = (doc.code || doc.title).trim().normalize("NFKC").replace(/[—–－]/g,"-");
  const term = encodeURIComponent(query);
  const number = query.match(/\d+(?:\.\d+)*-\d{4}$/)?.[0];
  const platforms = [
    ["道客巴巴", "https://www.doc88.com/tag/" + encodeURIComponent(number || query), "搜索此规范"],
    ["百度文库", "https://wenku.baidu.com/search?word=" + term, "搜索此规范"],
    ["豆丁网", "https://cn.bing.com/search?q=" + encodeURIComponent("site:docin.com " + (number || query)), "通过必应查找"],
  ];
  const block=el("section",null,"platform-previews");
  block.append(el("h3","第三方文档预览"),el("p","按「"+query+"」查找。可预览页数及下载费用以各平台为准。"));
  const grid=el("div",null,"platform-links");
  for(const [label,url,action] of platforms){
    const a=link(label,url,"modal-link");
    a.append(el("small",action+" ↗"));
    grid.append(a);
  }
  block.append(grid);
  return block;
}
async function showDoc(doc) {
  const token = ++activeDocument;
  const actions = $("#actions"),
    viewer = $("#viewer");
  $("#doccode").textContent = [doc.code, doc.kind]
    .filter(Boolean)
    .join("　/　");
  $("#doctitle").textContent = doc.title;
  actions.replaceChildren(link("官方条目 ↗", doc.source, "modal-link"));
  viewer.replaceChildren();
  $("dialog").showModal();
  if (doc.publicPdf) {
    const frame = el("iframe", null, "pdf-original");
    frame.title = doc.title + " PDF 全文";
    let original = navigator.pdfViewerEnabled === true && !matchMedia("(pointer: coarse)").matches;
    const toggle = button("", () => {original = !original; switchReader();}, "modal-link");
    function switchReader() {
      frame.src = original
        ? doc.publicPdf + "#toolbar=1&navpanes=1&pagemode=thumbs&view=FitH"
        : "./page-reader.html?" + new URLSearchParams({file:doc.publicPdf});
      toggle.textContent = original ? "逐页阅读" : "原版 PDF";
    }
    switchReader();
    const download = el("a", "下载 PDF", "modal-link");
    download.href = doc.publicPdf;
    download.download = [doc.code, doc.title].join(" ").replaceAll("/", "_") + ".pdf";
    actions.append(download, link("新窗口阅读", doc.publicPdf, "modal-link"), toggle);
    viewer.replaceChildren(frame);
    return;
  }
  if (doc.reader) {
    await openReader(doc, doc, token);
    return;
  }
  const status = el("p", "正在核对官方全文入口…");
  viewer.append(status);
  try {
    const endpoint =
      doc.env !== undefined
        ? "/api/environment?id=" + doc.env
        : "/api/text?" + new URLSearchParams({ type: doc.type, id: doc.id });
    const docs = doc.files || [await json(endpoint)];
    if (token !== activeDocument) return;
    status.textContent = docs.find(d=>d.reason)?.reason || "当前接入的来源未列出这份标准的全文附件。";
    let hasText = false;
    docs.forEach((d, i) => {
      if (d.reader && docs.length > 1)
        actions.append(
          button("阅读附件 " + (i + 1), () => openReader(doc, d, token)),
        );

      const suffix = docs.length > 1 ? " · 附件 " + (i + 1) : "";
      if (d.preview && !d.reader)
        actions.append(
          link(
            (doc.notice ? "打开附件" : "在线预览") + suffix,
            d.preview,
            "modal-link",
          ),
        );
      if (d.download && !d.reader)
        actions.append(
          link(
            (doc.notice ? "下载附件" : "下载全文") + suffix,
            d.download,
            "modal-link",
          ),
        );
      if (d.official)
        actions.append(link("官方全文说明", d.official, "modal-link"));

      hasText ||= Boolean(d.preview || d.download);
    });
    if (docs.length === 1 && docs[0].reader) {
      await openReader(doc, docs[0], token);
      return;
    }
    if(!hasText){
      const panel=el("section",null,"access-options");
      panel.append(platformPreviews(doc));
      function channel(label,hint,action,url){
        const row=el("div",null,"access-option"),body=el("div");
        body.append(el("strong",label),el("p",hint));
        row.append(body,link(action,url,"modal-link"));
        panel.append(row);
      }
      const offer=docs.find(d=>d.offer)?.offer;
      if(offer){
        channel("授权电子版 · ¥"+offer.priceCny,"中文电子版，付款后可下载带水印文件。报价查于 "+offer.checked+"，以购买页为准。","查看报价与下载条件",offer.url);
      }else{
        const keyword = (doc.code || "").trim() || doc.title;
        const resultsUrl = "https://www.ndls.org.cn/standard/index?keyword=" + encodeURIComponent(keyword);
        channel("查询授权电子版","在国家数字标准馆查看对应版本和售价。","查询标准馆",resultsUrl);
      }
      viewer.append(panel);
      const picker=el("input");picker.type="file";picker.accept="application/pdf,.pdf";picker.hidden=true;
      actions.append(picker,button("打开已有 PDF",()=>picker.click(),"modal-link"));
      picker.onchange=async()=>{
        const f=picker.files[0];
        if(!f)return;
        const signature=await f.slice(0,5).text();
        if(token!==activeDocument)return;
        if(signature!=="%PDF-"){status.textContent="请选择 PDF 格式的标准文件。";return;}
        if(localPreviewUrl)URL.revokeObjectURL(localPreviewUrl);
        localPreviewUrl=URL.createObjectURL(f);
        const frame=el("iframe",null,"pdf-original");frame.title=f.name;frame.src=localPreviewUrl+"#toolbar=1&navpanes=1";
        viewer.replaceChildren(el("p","本地文件 · "+f.name),frame);
      };
    }
    if (hasText) status.textContent = "全文将在官方阅读器或下载页面打开。";
  } catch {
    if (token === activeDocument) {
      status.textContent = "官方全文入口暂时无法连接，可在以下平台查找。";
      viewer.append(platformPreviews(doc));
    }
  }
}
function row(doc) {
  const node = el("article", null, "row"),
    entry = el("div", null, "entry"),
    meta = el("div", null, "meta");
  meta.append(
    el("b", doc.code),
    document.createTextNode(
      doc.kind +
        " · " +
        (doc.local !== undefined
          ? "公开 PDF"
          : doc.notice || doc.env !== undefined
            ? (doc.date ? doc.date + " 实施 · " : "") + "效力待核"
            : "现行"),
    ),
  );
  entry.append(meta, el("h3", doc.title));
  const cover = el("div", doc.code.split(/[ /0-9]/)[0] || "GB", "book");
  cover.setAttribute("aria-hidden", "true");
  node.append(
    cover,
    entry,
    button(doc.local !== undefined ? "预览全文" : "查阅", () => showDoc(doc)),
  );
  return node;
}
async function render(push = false, page = 1) {
  const token = ++currentSearch;
  const q = $("#query").value.trim(),
    scope = $("#scope").value;
  const verified = $("#verified").checked;
  const query = new URLSearchParams({ q, scope, page });
  if (verified) query.set("verified", "1");
  if (push)
    history.pushState(
      null,
      "",
      q || scope !== "all" || verified ? "?" + query : location.pathname,
    );
  $("#heading").textContent = q
    ? "检索结果"
    : verified
      ? "已核实现行的标准"
      : scope === "engineering"
        ? "工程建设规范"
        : scope === "environment"
          ? "生态环境标准"
          : scope === "food"
            ? "现行食品安全标准"
            : "常用工程验收及技术规范";
  const list = $("#list"),
    pager = $("#pager"),
    status = $("#status");
  status.textContent = "正在检索…";
  list.replaceChildren();
  pager.replaceChildren();
  try {
    const data = await json("/api/search?" + query);
    if (token !== currentSearch) return;
    status.textContent =
      (!q && verified && scope === "all"
        ? "输入关键词或标准编号，可查询官方标记为现行的条目。"
        : "") ||
      data.warning ||
      (data.rows.length
        ? q
          ? "本页 " + data.rows.length + " 条"
          : ""
        : "未找到匹配条目。可调整检索范围、缩短关键词，或查询官方来源。");
    if (data.warning)
      status.append(
        " ",
        link(
          "查询官方平台 ↗",
          "https://std.samr.gov.cn/search/std?q=" + encodeURIComponent(q),
        ),
      );
    if (data.indexDate)
      $("#catalog-date").textContent =
        "工程及生态环境目录整理于 " + data.indexDate + "。";
    list.append(...data.rows.map(row));
    if (data.pages > 1) {
      const flip = (n) => {
        render(true, n);
        $("#heading").scrollIntoView({ block: "start" });
      };
      const prev = button("上一页", () => flip(page - 1)),
        next = button("下一页", () => flip(page + 1));
      prev.disabled = page <= 1;
      next.disabled = page >= data.pages;
      pager.append(prev, el("span", page + " / " + data.pages), next);
    }
  } catch {
    if (token === currentSearch)
      status.textContent = "检索服务暂时不可用，请重新检索。";
  }
}
function restore() {
  const p = new URLSearchParams(location.search);
  $("#query").value = p.get("q") || "";
  $("#scope").value = ["food", "engineering", "environment"].includes(
    p.get("scope"),
  )
    ? p.get("scope")
    : "all";
  $("#verified").checked = p.get("verified") === "1";
  render(false, Math.max(1, Number.parseInt(p.get("page"), 10) || 1));
}
window.addEventListener("popstate", restore);
$("form").onsubmit = (e) => {
  e.preventDefault();
  submitSearch();
};
$("#scope").onchange = () => render(true);
$("#verified").onchange = () => render(true);
for (const b of document.querySelectorAll(".suggest button"))
  b.onclick = () => {
    $("#query").value = b.textContent;
    $("#scope").value = "all";
    submitSearch();
  };
document.addEventListener("keydown", (e) => {
  if (
    e.key === "/" &&
    !$("dialog").open &&
    !["INPUT", "SELECT"].includes(e.target.tagName)
  ) {
    e.preventDefault();
    $("#query").focus();
  }
});
restore();

// Axonometric building survey, drawn at the display's pixel density.
function drawCity() {
  const c = $("canvas"),
    w = c.clientWidth,
    h = c.clientHeight,
    d = window.devicePixelRatio || 1;
  c.width = w * d;
  c.height = h * d;
  const ctx = c.getContext("2d");
  ctx.scale((d * w) / 520, (d * h) / 300);
  const pos = (x, y, z) => [275 + (x - y) * 0.88, 218 + (x + y) * 0.38 - z];
  function line(points, color, width = 0.8) {
    ctx.beginPath();
    points.forEach(([x, y, z], i) =>
      ctx[i ? "lineTo" : "moveTo"](...pos(x, y, z)),
    );
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke();
  }
  for (let i = -360; i <= 360; i += 22) {
    line(
      [
        [i, -360, 0],
        [i, 360, 0],
      ],
      "#9abdeb",
      0.5,
    );
    line(
      [
        [-360, i, 0],
        [360, i, 0],
      ],
      "#9abdeb",
      0.5,
    );
  }
  function building(x, y, a, b, z) {
    const color = "#4887d6";
    const face = (points, fill) => {
      ctx.beginPath();
      points.forEach((p, i) => ctx[i ? "lineTo" : "moveTo"](...pos(...p)));
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.strokeStyle = color;
      ctx.lineWidth = 0.8;
      ctx.stroke();
    };
    face(
      [
        [x, y, z],
        [x + a, y, z],
        [x + a, y + b, z],
        [x, y + b, z],
      ],
      "#f1f8ff",
    );
    face(
      [
        [x, y + b, 0],
        [x + a, y + b, 0],
        [x + a, y + b, z],
        [x, y + b, z],
      ],
      "#b5d7ff",
    );
    face(
      [
        [x + a, y, 0],
        [x + a, y + b, 0],
        [x + a, y + b, z],
        [x + a, y, z],
      ],
      "#72a6e8",
    );
    for (let f = 7; f < z; f += 8)
      line(
        [
          [x, y + b, f],
          [x + a, y + b, f],
          [x + a, y, f],
        ],
        "#6099dc",
        0.65,
      );
    for (let i = 5; i < a; i += 7)
      line(
        [
          [x + i, y + b, 0],
          [x + i, y + b, z],
        ],
        "#5a90ce",
        0.6,
      );
    for (let i = 5; i < b; i += 7)
      line(
        [
          [x + a, y + i, 0],
          [x + a, y + i, z],
        ],
        "#497fbf",
        0.6,
      );
    line(
      [
        [x + 3, y + 3, z],
        [x + a - 3, y + 3, z],
        [x + a - 3, y + b - 3, z],
        [x + 3, y + b - 3, z],
        [x + 3, y + 3, z],
      ],
      color,
    );
  }
  building(-125, -110, 48, 45, 59);
  building(-51, -140, 39, 44, 103);
  building(13, -121, 52, 52, 143);
  building(80, -121, 58, 43, 77);
  building(-100, -32, 64, 37, 57);
  building(-20, -53, 48, 53, 107);
  building(58, -43, 64, 46, 72);
  building(-94, 39, 92, 34, 26);
  building(42, 30, 58, 39, 38);
}
new ResizeObserver(drawCity).observe($("canvas"));
