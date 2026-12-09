// Browser console helper. Uses same-site GET requests and prints metadata only.
(async () => {
  const site = "https://brandproof-dev.atlassian.net";
  const appId = "c9089565-21f7-4fe3-8c41-cf0e5f7230ce";
  const moduleKey = "brandproof-approved-library";
  if (location.origin !== site || !location.pathname.startsWith("/wiki")) {
    throw new Error("Open the shared Confluence site before running the inventory.");
  }

  const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  async function read(path) {
    const url = new URL(path, site);
    if (url.origin !== site || !url.pathname.startsWith("/wiki/api/v2/")) {
      throw new Error("Unexpected Confluence API URL.");
    }
    for (let attempt = 0; attempt < 4; attempt++) {
      const response = await fetch(url, {
        method: "GET",
        credentials: "same-origin",
        headers: { Accept: "application/json" },
        redirect: "error"
      });
      if (response.ok) return response.json();
      if (response.status !== 429 || attempt === 3) throw new Error(`HTTP ${response.status}`);
      const seconds = Number(response.headers.get("Retry-After"));
      await pause(Math.min(30000, Math.max(1000, seconds * 1000 || 1000 * (attempt + 1))));
    }
  }

  function metadata(item, type, match) {
    return {
      type, id: String(item.id), title: item.title, spaceId: String(item.spaceId),
      status: item.status, version: item.version?.number ?? null, match,
      url: item._links?.webui ? new URL("/wiki" + item._links.webui.replace(/^\/wiki/, ""), site).href : null
    };
  }

  function findMacro(value) {
    const root = typeof value === "string" ? JSON.parse(value) : value;
    if (!root || typeof root !== "object") throw new Error("Missing or invalid ADF body");
    const pending = [root];
    let candidate = false;
    while (pending.length) {
      const node = pending.pop();
      if (["extension", "inlineExtension", "bodiedExtension", "multiBodiedExtension"].includes(node?.type)) {
        const attrs = JSON.stringify(node.attrs || {});
        if (attrs.includes(moduleKey)) {
          if (attrs.includes(appId)) return "app and module match";
          candidate = true;
        }
      }
      if (Array.isArray(node?.content)) pending.push(...node.content);
    }
    return candidate ? "module match, verify app in the editor" : null;
  }

  const report = { site, rulebook: null, scanned: { pages: 0, blogposts: 0 }, matches: [], failures: [] };
  try {
    report.rulebook = metadata(await read("/wiki/api/v2/pages/917506"), "page", "configured rulebook");
  } catch (error) {
    report.failures.push({ type: "rulebook", id: "917506", error: error.message });
  }
  for (const type of ["pages", "blogposts"]) {
    const seen = new Set();
    let path = `/wiki/api/v2/${type}?limit=25&status=current&body-format=atlas_doc_format`;
    while (path) {
      if (seen.has(path)) {
        report.failures.push({ type, error: "Pagination repeated a cursor" });
        break;
      }
      seen.add(path);
      let batch;
      try {
        batch = await read(path);
        if (!Array.isArray(batch.results)) throw new Error("Invalid paginated results");
      } catch (error) {
        report.failures.push({ type, error: error.message });
        break;
      }
      for (const item of batch.results) {
        try {
          const page = item.body?.atlas_doc_format?.value != null
            ? item
            : await read(`/wiki/api/v2/${type}/${encodeURIComponent(item.id)}?body-format=atlas_doc_format`);
          const match = findMacro(page.body?.atlas_doc_format?.value);
          report.scanned[type]++;
          if (match) report.matches.push(metadata(page, type, match));
        } catch (error) {
          report.failures.push({ type, id: String(item.id), error: error.message });
        }
      }
      path = batch._links?.next || null;
      await pause(250);
    }
  }
  console.table(report.matches);
  console.table(report.failures);
  console.log("BRANDPROOF_PAGE_INVENTORY", JSON.stringify(report, null, 2));
  return report;
})();
