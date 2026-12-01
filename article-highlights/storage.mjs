const database = new Promise((resolve, reject) => {
  const open = indexedDB.open("article-highlights", 1);
  open.onupgradeneeded = () => {
    const db = open.result;
    const highlights = db.createObjectStore("highlights", { keyPath: "id" });
    highlights.createIndex("article", "article");
    const translations = db.createObjectStore("translations", { keyPath: ["article", "source"] });
    translations.createIndex("article", "article");
  };
  open.onsuccess = () => resolve(open.result);
  open.onerror = () => reject(open.error);
});

async function transact(store, mode, action) {
  const db = await database;
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(store, mode);
    transaction.onabort = () => reject(transaction.error);
    const request = action(transaction.objectStore(store));
    transaction.oncomplete = () => resolve(request?.result);
  });
}

export function readHighlights(article) {
  return transact("highlights", "readonly", (store) => store.index("article").getAll(article));
}

export function saveHighlight(highlight) {
  return transact("highlights", "readwrite", (store) => store.put(highlight));
}

export function deleteHighlight(id) {
  return transact("highlights", "readwrite", (store) => store.delete(id));
}

export function readTranslations(article) {
  return transact("translations", "readonly", (store) => store.index("article").getAll(article));
}

export function saveTranslation(article, source, text) {
  return transact("translations", "readwrite", (store) => store.put({ article, source, text }));
}
