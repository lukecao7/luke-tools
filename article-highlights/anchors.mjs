const BLOCK = "address, article, blockquote, dd, div, dt, figcaption, h1, h2, h3, h4, h5, h6, li, p, pre, section, td, th";
const CONTEXT_SIZE = 48;

export function selectionLanguage(node) {
  const element = node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement;
  return element.closest(".translation") ? "zh" : "source";
}

export class TextIndex {
  constructor(article, language) {
    this.entries = [];
    this.entriesByNode = new Map();
    const walker = document.createTreeWalker(article, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, (node) => {
      if (node.nodeType === Node.TEXT_NODE || node.tagName === "BR") return NodeFilter.FILTER_ACCEPT;
      if (language === "source" && node.classList.contains("translation")) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_SKIP;
    });

    let raw = "";
    let lastBlock = null;
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (selectionLanguage(node) !== language) continue;
      if (node.nodeType !== Node.TEXT_NODE) {
        raw += " ";
        continue;
      }
      if (!node.data) continue;
      const block = node.parentElement.closest(".translation") ?? node.parentElement.closest(BLOCK);
      if (raw && block !== lastBlock) raw += " ";
      const start = raw.length;
      raw += node.data;
      const entry = { node, start, end: raw.length };
      this.entries.push(entry);
      this.entriesByNode.set(node, entry);
      lastBlock = block;
    }
    this.rawLength = raw.length;
    this.offsets = [];
    this.text = "";
    for (const word of raw.matchAll(/\S+/gu)) {
      if (this.text) {
        this.text += " ";
        this.offsets.push(word.index - 1);
      }
      this.text += word[0];
      for (let offset = 0; offset < word[0].length; offset++) this.offsets.push(word.index + offset);
    }
    let hash = 2166136261;
    for (let offset = 0; offset < this.text.length; offset++) {
      hash = Math.imul(hash ^ this.text.charCodeAt(offset), 16777619);
    }
    this.fingerprint = `${this.text.length}:${hash >>> 0}`;
  }

  quote(range) {
    const rawStart = this.boundary(range, true);
    const rawEnd = this.boundary(range, false);
    const start = lowerBound(this.offsets, rawStart);
    const end = lowerBound(this.offsets, rawEnd);
    const selected = this.text.slice(start, end);
    const exact = selected.trim();
    if (!exact) return null;
    const position = start + selected.length - selected.trimStart().length;
    return {
      exact,
      position,
      prefix: this.text.slice(Math.max(0, position - CONTEXT_SIZE), position),
      suffix: this.text.slice(position + exact.length, position + exact.length + CONTEXT_SIZE),
      fingerprint: this.fingerprint,
    };
  }

  boundary(range, isStart) {
    const node = isStart ? range.startContainer : range.endContainer;
    const offset = isStart ? range.startOffset : range.endOffset;
    const entry = this.entriesByNode.get(node);
    if (entry) return entry.start + offset;

    const caret = document.createRange();
    caret.setStart(node, offset);
    const following = this.entries.find(({ node }) => caret.comparePoint(node, 0) >= 0);
    return following?.start ?? this.rawLength;
  }

  locate(quote) {
    const position = locateQuote(this.text, this.fingerprint, quote);
    if (position === -1) return [];
    const start = this.offsets[position];
    const end = this.offsets[position + quote.exact.length - 1] + 1;
    return this.entries.filter((entry) => entry.start < end && entry.end > start).map((entry) => {
      const range = document.createRange();
      range.setStart(entry.node, Math.max(0, start - entry.start));
      range.setEnd(entry.node, Math.min(entry.node.length, end - entry.start));
      return range;
    });
  }
}

function lowerBound(values, target) {
  let low = 0;
  let high = values.length;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (values[middle] < target) low = middle + 1;
    else high = middle;
  }
  return low;
}

function locateQuote(text, fingerprint, { exact, position, prefix, suffix, fingerprint: previous }) {
  if (fingerprint === previous && text.startsWith(exact, position)) return position;
  const first = text.indexOf(exact);
  if (first === -1 || text.indexOf(exact, first + 1) === -1) return first;

  let best = -1;
  let bestScore = 0;
  for (let match = first; match !== -1; match = text.indexOf(exact, match + 1)) {
    const score = contextLength(text, match - 1, prefix, -1) +
      contextLength(text, match + exact.length, suffix, 1);
    if (score > bestScore) {
      bestScore = score;
      best = match;
    } else if (score === bestScore) {
      best = -1;
    }
  }
  return best;
}

function contextLength(text, start, context, step) {
  let matched = 0;
  let index = step === 1 ? 0 : context.length - 1;
  while (index >= 0 && index < context.length && text[start] === context[index]) {
    matched++;
    index += step;
    start += step;
  }
  return matched;
}
