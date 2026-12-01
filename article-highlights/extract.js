(() => {
  if (!document.body) return null;
  const article = new Readability(document.cloneNode(true)).parse();
  const fallback = document.querySelector("article, main, [role=main]");
  const content = article?.content || fallback?.innerHTML;
  if (!content?.trim()) return null;

  return {
    url: location.href,
    base: document.baseURI,
    title: article?.title || fallback?.querySelector("h1")?.textContent || document.title,
    lang: article?.lang || document.documentElement.lang,
    dir: article?.dir || document.documentElement.dir,
    content,
  };
})();
