"use strict";
async function openReader(doc, file, token) {
  const viewer = $("#viewer");
  const current = () =>
    token === activeDocument &&
    $("dialog").open &&
    viewer.dataset.key === file.reader;
  viewer.dataset.key = file.reader;
  viewer.replaceChildren(el("p", "正在准备全文…", "reader-message"));
  let metadata;
  try {
    const response = await fetch("/api/reader?key=" + file.reader);
    metadata = await response.json();
    if (!response.ok) throw Error(metadata.error || "无法载入全文");
  } catch (error) {
    if (current())
      viewer.replaceChildren(
        el(
          "p",
          error.message || "无法读取附件，请打开官方条目。",
          "reader-message",
        ),
      );
    if(current() && file.preview) viewer.append(link("打开官方预览",file.preview,"modal-link"));
    if(current() && file.download) viewer.append(link("前往官方下载页",file.download,"modal-link"));
    return;
  }
  if (!current()) return;
  const frame = el("div", null, "paper-frame"),
    toolbar = el("div", null, "reader-tools");
  const message = el("span", "", "read-status");
  message.setAttribute("role", "status");
  const input = el("input");
  input.type = "number";
  input.min = 1;
  input.max = metadata.pages;
  input.value = 1;
  input.setAttribute("aria-label", "跳转到页码");
  let n = 1,
    zoom = 1,
    version = 0;
  const prev = button("上一页", () => paint(n - 1)),
    next = button("下一页", () => paint(n + 1));
  const scale = el("select");
  scale.setAttribute("aria-label", "页面缩放");
  for (const [value, name] of [
    [1, "适应宽度"],
    [1.35, "135%"],
    [1.75, "175%"],
  ]) {
    const opt = el("option", name);
    opt.value = value;
    scale.append(opt);
  }
  scale.onchange = () => {
    zoom = Number(scale.value);
    paint(n);
  };
  input.onchange = () => paint(Number(input.value));
  input.onkeydown = (e) => {
    if (e.key === "Enter") paint(Number(input.value));
  };
  const savePanel = el("div", null, "save-panel");
  savePanel.hidden = true;
  const name = el("input");
  name.type = "text";
  name.maxLength = 135;
  name.value = [doc.code, doc.title].filter(Boolean).join(" ");
  const location = el("select");
  for (const [value, label] of [
    ["downloads", "下载文件夹"],
    ["desktop", "桌面"],
    ["documents", "文稿"],
    ["custom", "其他位置…（系统选择器）"],
  ]) {
    const o = el("option", label);
    o.value = value;
    location.append(o);
  }
  const nameLabel = el("label", "文件名");
  nameLabel.append(name);
  const locationLabel = el("label", "保存位置");
  locationLabel.append(location);
  const save = button(
    "下载 PDF",
    () => {
      savePanel.hidden = false;
      name.focus();
      name.select();
    },
    "modal-link",
  );
  const cancel = button("取消", () => {
    savePanel.hidden = true;
    save.focus();
  });
  const confirm = button(
    "保存 PDF",
    async () => {
      if (!name.value.trim()) {
        name.focus();
        return;
      }
      confirm.disabled = true;
      cancel.disabled = true;
      message.textContent =
        location.value === "custom"
          ? "请在系统窗口选择文件夹…"
          : "正在保存 PDF…";
      try {
        const res = await fetch("/api/save", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Yicheng-Action": "save-as",
          },
          body: JSON.stringify({
            key: file.reader,
            name: name.value.trim(),
            location: location.value,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw Error(data.error);
        message.textContent =
          data.status === "saved"
            ? "已保存至" +
              (location.value === "custom"
                ? "所选位置"
                : location.selectedOptions[0].textContent) +
              " · " +
              (data.name || name.value)
            : "已取消保存";
        if (data.status === "saved") savePanel.hidden = true;
      } catch (err) {
        message.textContent = err.message || "保存失败，请重试。";
      } finally {
        confirm.disabled = false;
        cancel.disabled = false;
      }
    },
    "save-document",
  );
  savePanel.append(nameLabel, locationLabel, confirm, cancel);
  toolbar.append(
    prev,
    input,
    el("span", "/ " + metadata.pages + " 页"),
    next,
    scale,
  );
  const original = doc.local !== undefined
    ? "/pdf/" + encodeURIComponent(doc.code.replaceAll(" ", "")) + ".pdf"
    : "/api/original.pdf?" + new URLSearchParams({key:file.reader,name:doc.code || doc.title});
  const embedded=el("iframe",null,"pdf-original");
  embedded.title=doc.title+" PDF 全文";
  const controls=el("div",null,"pdf-actions");
  const actions=$("#actions");
  actions.querySelector(".pdf-actions")?.remove();
  actions.append(controls);
  let native=navigator.pdfViewerEnabled === true;
  const toggle=button("",()=>{native=!native;switchView();},"modal-link");
  const onThisMac = ["localhost", "127.0.0.1"].includes(window.location.hostname);
  let download = save;
  if (!onThisMac) {
    download = el("a", "下载 PDF", "modal-link");
    download.href = original;
    download.download = [doc.code, doc.title].filter(Boolean).join(" ").replace(/[/\\]/g, "_") + ".pdf";
  }
  controls.append(download,link("新窗口阅读",original,"modal-link"),toggle);
  function switchView(){
    savePanel.hidden=true;
    message.textContent="";
    version++;
    toggle.textContent=native?"逐页阅读":"原版 PDF";
    if(native){
      embedded.src=original+"#toolbar=1&navpanes=1&pagemode=thumbs&view=FitH";
      viewer.replaceChildren(savePanel,message,embedded);
    }else{
      viewer.replaceChildren(savePanel,toolbar,message,frame);
      paint(n);
    }
  }
  function paint(page) {
    n = Math.max(1, Math.min(metadata.pages, Math.round(page) || 1));
    input.value = n;
    prev.disabled = n <= 1;
    next.disabled = n >= metadata.pages;
    const ticket = ++version;
    message.textContent = "正在绘制第 " + n + " 页…";
    const img = new Image();
    img.alt = doc.title + "，第 " + n + " 页";
    img.style.width = Math.round(zoom * 100) + "%";
    img.onload = () => {
      if (ticket !== version || !current()) return;
      frame.replaceChildren(img);
      frame.scrollTop = 0;
      message.textContent = "第 " + n + " 页，共 " + metadata.pages + " 页";
    };
    img.onerror = () => {
      if (ticket !== version || !current()) return;
      frame.replaceChildren(button("重新加载本页", () => paint(n)));
      message.textContent = "此页未能载入。";
    };
    img.src =
      "/api/page?" +
      new URLSearchParams({
        key: file.reader,
        page: n,
        width: zoom > 1 ? 1900 : 1400,
      });
  }
  switchView();
}
