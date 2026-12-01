export function webUrl(value, base) {
  try {
    const url = new URL(value, base);
    if (!["https:", "http:"].includes(url.protocol) || url.username || url.password) return null;
    return url;
  } catch {
    return null;
  }
}

export function articleKey(source) {
  const url = new URL(source);
  if (!/^#!?\//.test(url.hash)) url.hash = "";
  for (const key of [...url.searchParams.keys()]) {
    if (/^(utm_.+|fbclid|gclid|msclkid)$/i.test(key)) url.searchParams.delete(key);
  }
  return url.href;
}

export function snapshotKey(tabId) {
  return `reader:${tabId}`;
}
