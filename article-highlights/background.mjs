import { snapshotKey, webUrl } from "./urls.mjs";

const opening = new Set();

chrome.action.onClicked.addListener(async (tab) => {
  if (!tab.id || opening.has(tab.id)) return;

  const source = webUrl(tab.url);
  if (!source) {
    await chrome.action.setBadgeText({ tabId: tab.id, text: "!" });
    await chrome.action.setTitle({ tabId: tab.id, title: "拾句 · 请先打开一篇网页文章" });
    return;
  }

  opening.add(tab.id);
  let readerTab;
  try {
    let article;
    let readError = "";
    try {
      const [result] = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        files: ["vendor/Readability.js", "extract.js"],
      });
      article = result?.result;
      if (!article) readError = "没有提取到正文。可以确认原文已加载后再打开拾句。";
    } catch (error) {
      console.warn("Could not read the current tab", error);
      readError = "Chrome 未允许读取此页。请在普通网页文章中使用拾句。";
    }

    const actualSource = webUrl(article?.url) ?? source;
    const readerUrl = new URL(chrome.runtime.getURL("reader.html"));
    readerUrl.searchParams.set("source", actualSource.href);

    readerTab = await chrome.tabs.create({
      windowId: tab.windowId,
      index: tab.index + 1,
      active: false,
    });
    await chrome.storage.session.set({
      [snapshotKey(readerTab.id)]: {
        article,
        source: actualSource.href,
        readError,
      },
    });
    await chrome.tabs.update(readerTab.id, { url: readerUrl.href, active: true });
  } catch (error) {
    console.warn("Could not open the reader", error);
    if (readerTab) await chrome.tabs.remove(readerTab.id).catch(() => {});
    await chrome.action.setBadgeText({ tabId: tab.id, text: "!" }).catch(() => {});
    await chrome.action.setTitle({ tabId: tab.id, title: "拾句 · 打开阅读页失败，请重试" }).catch(() => {});
  } finally {
    opening.delete(tab.id);
  }
});

chrome.tabs.onRemoved.addListener((tabId) => {
  void chrome.storage.session.remove(snapshotKey(tabId));
});
