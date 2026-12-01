import DOMPurify from "./vendor/purify.mjs";
import { webUrl } from "./urls.mjs";

const TRANSLATABLE = "p, h1, h2, h3, h4, h5, h6, blockquote, li, dt, dd, figcaption, caption, th, td, div, section";

export function renderContent(body, snapshot, source) {
  const fragment = DOMPurify.sanitize(snapshot.content, {
    RETURN_DOM_FRAGMENT: true,
    ALLOWED_TAGS: [
      "a", "article", "b", "blockquote", "br", "caption", "cite", "code", "dd", "del",
      "div", "dl", "dt", "em", "figcaption", "figure", "h1", "h2", "h3", "h4",
      "h5", "h6", "hr", "i", "img", "kbd", "li", "mark", "ol", "p", "pre", "q",
      "s", "samp", "section", "small", "span", "strong", "sub", "sup", "table",
      "tbody", "td", "th", "thead", "tfoot", "tr", "u", "ul", "var",
    ],
    ALLOWED_ATTR: ["alt", "colspan", "dir", "height", "href", "lang", "rowspan", "scope", "src", "start", "title", "width"],
    ALLOW_ARIA_ATTR: false,
    ALLOW_DATA_ATTR: false,
    FORBID_CONTENTS: ["button", "form", "iframe", "nav", "noscript", "object", "script", "style", "template"],
  });

  const base = webUrl(snapshot.base) ?? source;
  for (const link of fragment.querySelectorAll("a[href]")) {
    const url = webUrl(link.getAttribute("href"), base);
    if (url) {
      link.href = url.href;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
    } else {
      link.removeAttribute("href");
    }
  }
  for (const image of fragment.querySelectorAll("img")) {
    const url = image.hasAttribute("src") && webUrl(image.getAttribute("src"), base);
    if (url) {
      image.loading = "lazy";
      image.decoding = "async";
      image.referrerPolicy = "no-referrer";
      image.src = url.href;
    } else if (!image.getAttribute("src")?.match(/^data:image\/(png|jpeg|gif|webp);base64,/i)) {
      image.remove();
    }
  }

  const firstHeading = fragment.querySelector("h1");
  if (firstHeading?.textContent.trim() === snapshot.title?.trim()) firstHeading.remove();
  const hasContent = Boolean(fragment.textContent.trim());
  if (hasContent) body.replaceChildren(fragment);
  return hasContent;
}

export function translationUnits(article, declaredLanguage) {
  const language = declaredLanguage?.trim().toLowerCase().split(/[-_]/)[0];
  if (language && !["en", "und", "mul"].includes(language)) return [];

  const units = [];
  for (const element of article.querySelectorAll(TRANSLATABLE)) {
    if (element.querySelector(TRANSLATABLE)) continue;
    const source = element.innerText.trim();
    if (!/\p{Script=Latin}/u.test(source)) continue;
    units.push({ element, source });
  }
  if (!language || language === "und" || language === "mul") {
    const text = article.innerText;
    const latin = text.match(/\p{Script=Latin}/gu)?.length ?? 0;
    const letters = text.match(/\p{Letter}/gu)?.length ?? 0;
    if (latin < letters * 0.8) return [];
  }
  return units;
}
