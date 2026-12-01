import { selectionLanguage, TextIndex } from "./anchors.mjs";
import { renderContent, translationUnits } from "./content.mjs";
import { deleteHighlight, readHighlights, readTranslations, saveHighlight, saveTranslation } from "./storage.mjs";
import { articleKey, snapshotKey, webUrl } from "./urls.mjs";

const article = document.getElementById("article");
const title = document.getElementById("title");
const history = document.getElementById("history");
const historyToggle = document.getElementById("history-toggle");
const historyList = document.getElementById("history-list");
const save = document.getElementById("save");
const translate = document.getElementById("translate");
const notice = document.getElementById("notice");
const readState = document.getElementById("read-state");
const source = webUrl(new URL(location.href).searchParams.get("source"));
const key = source && articleKey(source.href);
const changes = new BroadcastChannel("article-highlights");
const indexes = new Map();
const languagePair = { sourceLanguage: "en", targetLanguage: "zh" };

let units = [];
let highlights = [];
let pendingSelection;
let noticeTimer;
let focusTimer;
let translationVisible = true;
let pointerDown = false;
let saving = false;

function announce(message, duration = 4200) {
  clearTimeout(noticeTimer);
  notice.textContent = message;
  notice.hidden = !message;
  if (duration) noticeTimer = setTimeout(() => { notice.hidden = true; }, duration);
}

function setHistory(open, returnFocus = false) {
  history.hidden = !open;
  historyToggle.setAttribute("aria-expanded", String(open));
  document.getElementById("workspace").classList.toggle("history-open", open);
  if (returnFocus) historyToggle.focus();
}

function getIndex(language) {
  if (!indexes.has(language)) indexes.set(language, new TextIndex(article, language));
  return indexes.get(language);
}

function highlightRanges(ranges, name, priority = 0) {
  const overlay = new Highlight();
  overlay.priority = priority;
  for (const range of ranges) overlay.add(range);
  CSS.highlights.set(name, overlay);
}

function renderHighlights() {
  const ranges = [];
  const items = [];
  for (const highlight of highlights) {
    const located = article.hidden ? [] : getIndex(highlight.language).locate(highlight.quote);
    ranges.push(...located);
    items.push(historyItem(highlight, located));
  }
  highlightRanges(ranges, "saved");
  historyList.replaceChildren(...items);
  document.getElementById("history-empty").hidden = highlights.length > 0;
  document.getElementById("count").textContent = highlights.length;
}

function historyItem(highlight, located) {
  const item = document.createElement("li");
  item.className = "history-item";
  const quote = document.createElement(located.length ? "button" : "div");
  quote.className = "history-quote";
  quote.textContent = highlight.quote.exact;
  if (located.length) {
    quote.type = "button";
    quote.title = "跳到这处划线";
    quote.addEventListener("click", () => jumpTo(highlight, located));
  } else {
    quote.style.webkitLineClamp = "unset";
  }

  const footer = document.createElement("footer");
  const label = document.createElement("span");
  label.className = "history-label";
  const language = highlight.language === "zh" ? "译文" : "原文";
  label.textContent = located.length ? language : `${language} · 当前页面无法定位`;
  const remove = document.createElement("button");
  remove.type = "button";
  remove.className = "delete-button";
  remove.textContent = "删除";
  remove.setAttribute("aria-label", `删除划线 ${highlight.quote.exact.slice(0, 24)}`);
  remove.addEventListener("click", async () => {
    try {
      await deleteHighlight(highlight.id);
      CSS.highlights.delete("focused");
      await refreshHighlights();
      changes.postMessage(key);
      announce("已删除划线");
    } catch (error) {
      console.warn("Could not delete the highlight", error);
      announce("删除失败，请重试。");
    }
  });
  footer.append(label, remove);
  item.append(quote, footer);
  return item;
}

function jumpTo(highlight, ranges) {
  if (highlight.language === "zh" && !translationVisible) showTranslation(true);
  if (matchMedia("(max-width: 999px)").matches) setHistory(false, true);
  const rectangle = ranges[0].getBoundingClientRect();
  window.scrollTo({ top: window.scrollY + rectangle.top - 115, behavior: "instant" });
  highlightRanges(ranges, "focused", 1);
  clearTimeout(focusTimer);
  focusTimer = setTimeout(() => CSS.highlights.delete("focused"), 1900);
}

async function refreshHighlights() {
  highlights = (await readHighlights(key)).sort((a, b) => b.created - a.created);
  renderHighlights();
}

function hideSelection() {
  pendingSelection = null;
  save.hidden = true;
}

function updateSelection() {
  const selection = getSelection();
  if (article.hidden || pointerDown || !selection.rangeCount || selection.isCollapsed) return hideSelection();
  const range = selection.getRangeAt(0);
  if (!article.contains(range.startContainer) || !article.contains(range.endContainer)) return hideSelection();
  const language = selectionLanguage(range.startContainer);
  if (language !== selectionLanguage(range.endContainer)) return hideSelection();
  const quote = getIndex(language).quote(range);
  if (!quote) return hideSelection();
  pendingSelection = { language, quote };

  const rect = [...range.getClientRects()].findLast((box) => box.width > 0 && box.bottom > 66 && box.top < innerHeight);
  save.hidden = !rect;
  if (!rect) return;
  save.textContent = language === "zh" ? "划线译文" : "划线";
  save.style.left = `${Math.min(innerWidth - save.offsetWidth - 8, Math.max(8, rect.left))}px`;
  save.style.top = `${rect.bottom + 46 < innerHeight ? rect.bottom + 7 : Math.max(66, rect.top - 41)}px`;
}

async function commitSelection() {
  if (!pendingSelection || saving) return;
  saving = true;
  const { language, quote } = pendingSelection;
  const range = getSelection().rangeCount ? getSelection().getRangeAt(0).cloneRange() : null;
  try {
    const duplicate = highlights.some((mark) => mark.language === language &&
      mark.quote.exact === quote.exact && mark.quote.prefix === quote.prefix && mark.quote.suffix === quote.suffix &&
      (mark.quote.fingerprint !== quote.fingerprint || mark.quote.position === quote.position));
    if (!duplicate) {
      await saveHighlight({ id: crypto.randomUUID(), article: key, created: Date.now(), language, quote });
      await refreshHighlights();
      changes.postMessage(key);
    }
    const selection = getSelection();
    if (range && selection.rangeCount &&
        range.compareBoundaryPoints(Range.START_TO_START, selection.getRangeAt(0)) === 0 &&
        range.compareBoundaryPoints(Range.END_TO_END, selection.getRangeAt(0)) === 0) {
      selection.removeAllRanges();
    }
    updateSelection();
    announce(duplicate ? "这段文字已经划线" : "已保存划线");
  } catch (error) {
    console.warn("Could not save the highlight", error);
    announce("划线保存失败，请重试。");
  } finally {
    saving = false;
  }
}

function addTranslation(unit, text) {
  const translation = document.createElement("span");
  translation.className = "translation";
  translation.lang = "zh-CN";
  translation.dir = "ltr";
  translation.textContent = text;
  unit.element.append(translation);
  unit.translated = true;
  indexes.delete("zh");
}

function showTranslation(visible) {
  translationVisible = visible;
  article.classList.toggle("original-only", !visible);
  updateTranslateButton();
  updateSelection();
}

function updateTranslateButton() {
  translate.textContent = units.some((unit) => !unit.translated) ? "译成中文" :
    translationVisible ? "只看原文" : "显示译文";
}

async function translateArticle() {
  const missing = units.filter((unit) => !unit.translated);
  if (!missing.length) {
    showTranslation(!translationVisible);
    return;
  }
  if (!globalThis.Translator) {
    announce("当前 Chrome 无法使用本机翻译。请使用 Chrome 138 或更新版本。");
    return;
  }

  showTranslation(true);
  translate.disabled = true;
  translate.textContent = "翻译中…";
  let translator;
  let translated = 0;
  try {
    const availability = await Translator.availability(languagePair);
    if (availability === "unavailable") {
      announce("此 Chrome 环境无法使用英中本机翻译。");
      return;
    }
    if (availability !== "available") announce("正在准备 Chrome 的英中语言包…", 0);
    translator = await Translator.create({
      ...languagePair,
      signal: AbortSignal.timeout(120000),
      monitor(monitor) {
        monitor.addEventListener("downloadprogress", (event) => {
          const percent = Math.round(event.loaded * 100);
          if (percent < 100) announce(`正在下载英中语言包 ${percent}%`, 0);
        });
      },
    });
    announce("", 0);
    const cache = new Map();
    for (const unit of missing) {
      let text = cache.get(unit.source);
      if (!text) {
        text = (await translator.translate(unit.source, { signal: AbortSignal.timeout(30000) })).trim();
        if (!text) throw new Error("Empty translation");
        await saveTranslation(key, unit.source, text);
        cache.set(unit.source, text);
      }
      addTranslation(unit, text);
      translated++;
    }
    announce("已显示英中对照");
  } catch (error) {
    console.warn("Could not translate the article", error);
    announce(translated ? "已保留完成的译文。点击「译成中文」可重试剩余段落。" :
      "翻译暂时失败。首次使用需联网下载语言包，可以稍后重试。");
  } finally {
    translator?.destroy();
    translate.disabled = false;
    updateTranslateButton();
    if (translated) renderHighlights();
  }
}

async function initialize() {
  if (!source) {
    readState.textContent = "请先打开一篇网页文章，再点击 Chrome 工具栏里的拾句图标。";
    return;
  }
  const sourceLink = document.getElementById("source-link");
  sourceLink.href = source.href;
  sourceLink.hidden = false;
  historyToggle.hidden = false;

  const tab = await chrome.tabs.getCurrent();
  const snapshot = tab && (await chrome.storage.session.get(snapshotKey(tab.id)))[snapshotKey(tab.id)];
  const data = snapshot?.source === source.href ? snapshot.article : null;
  if (data && renderContent(document.getElementById("content"), data, source)) {
    title.textContent = data.title?.trim() || source.hostname;
    document.title = `${title.textContent} · 拾句`;
    const site = document.getElementById("site");
    site.textContent = source.hostname.replace(/^www\./i, "");
    site.hidden = false;
    article.lang = data.lang || "und";
    if (data.dir === "rtl") article.dir = "rtl";
    article.hidden = false;
    readState.hidden = true;
    units = translationUnits(article, data.lang);
    if (units.length) {
      if (article.lang === "und") article.lang = "en";
      const cached = new Map((await readTranslations(key)).map(({ source, text }) => [source, text]));
      for (const unit of units) {
        if (cached.has(unit.source)) addTranslation(unit, cached.get(unit.source));
      }
      translate.hidden = false;
      updateTranslateButton();
    }
  } else {
    readState.textContent = snapshot?.readError || "请打开原文，再点击拾句重新加载阅读页。";
  }
  await refreshHighlights();
  if (article.hidden && highlights.length) setHistory(true);
}

translate.addEventListener("click", translateArticle);
historyToggle.addEventListener("click", () => setHistory(history.hidden));
document.getElementById("history-close").addEventListener("click", () => setHistory(false, true));
save.addEventListener("pointerdown", (event) => event.preventDefault());
save.addEventListener("click", commitSelection);
article.addEventListener("pointerdown", () => {
  pointerDown = true;
  hideSelection();
});
window.addEventListener("pointerup", () => {
  pointerDown = false;
  requestAnimationFrame(updateSelection);
});
window.addEventListener("pointercancel", () => {
  pointerDown = false;
  updateSelection();
});
window.addEventListener("keydown", (event) => {
  if (event.code === "KeyH" && event.altKey && event.shiftKey && !event.ctrlKey && !event.metaKey) {
    updateSelection();
    if (pendingSelection) {
      event.preventDefault();
      void commitSelection();
    }
  }
  if (event.key === "Escape" && !history.hidden) setHistory(false, true);
});
document.addEventListener("selectionchange", updateSelection);
window.addEventListener("scroll", updateSelection, { passive: true });
window.addEventListener("resize", updateSelection);
changes.addEventListener("message", (event) => {
  if (event.data === key) refreshHighlights().catch(console.warn);
});

initialize().catch((error) => {
  console.warn("Could not initialize the reader", error);
  if (article.hidden) readState.textContent = "阅读页打开失败。请返回原文重试。";
  else announce("读取本地记录失败，请刷新重试。");
});
