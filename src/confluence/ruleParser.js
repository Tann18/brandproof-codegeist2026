import api, { route } from "@forge/api";
import { DEFAULT_BRAND_RULES } from "../contracts/types.js";

export const RULEBOOK_TITLE = "Brand & Ad Guidelines";
export const FALLBACK_SOURCE_TITLE =
  "DEFAULT FALLBACK — not verified against live company guidelines";

const SECTION_NAMES = new Map([
  ["approvedbrandcolors", "colors"],
  ["platformimagedimensions", "dimensions"],
  ["bannedlegalphrases", "bannedPhrases"],
  ["requireddisclaimers", "requiredDisclaimers"],
  ["contrastrequirements", "contrast"]
]);

function decodeHtmlEntities(value) {
  const named = {
    amp: "&",
    apos: "'",
    gt: ">",
    lt: "<",
    nbsp: " ",
    quot: '"',
    ldquo: "“",
    rdquo: "”",
    lsquo: "‘",
    rsquo: "’",
    mdash: "—",
    ndash: "–",
    hellip: "…"
  };

  return String(value).replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (entity, key) => {
    if (key[0] === "#") {
      const codePoint = key[1].toLowerCase() === "x"
        ? Number.parseInt(key.slice(2), 16)
        : Number.parseInt(key.slice(1), 10);
      try {
        return String.fromCodePoint(codePoint);
      } catch {
        return entity;
      }
    }
    return named[key.toLowerCase()] ?? entity;
  });
}

function htmlToText(html) {
  return decodeHtmlEntities(String(html)
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(?:p|li|tr|h[1-6]|div|table)\s*>/gi, "\n")
    .replace(/<\/(?:td|th)\s*>/gi, " | ")
    .replace(/<[^>]*>/g, " "))
    .replace(/\u00a0/g, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n */g, "\n")
    .trim();
}

function normalizeHeading(value) {
  return htmlToText(value)
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]/g, "");
}

function extractSections(storage) {
  const headings = [...storage.matchAll(/<(h[1-6])\b[^>]*>([\s\S]*?)<\/\1\s*>/gi)];
  const sections = new Map();

  for (let index = 0; index < headings.length; index += 1) {
    const heading = headings[index];
    const sectionName = SECTION_NAMES.get(normalizeHeading(heading[2]));
    if (!sectionName) continue;

    if (sections.has(sectionName)) {
      throw new Error(`The ${sectionName} section appears more than once.`);
    }

    const start = heading.index + heading[0].length;
    const nextHeading = headings[index + 1];
    const end = nextHeading ? nextHeading.index : storage.length;
    sections.set(sectionName, storage.slice(start, end));
  }

  const required = ["colors", "dimensions", "bannedPhrases", "requiredDisclaimers", "contrast"];
  const missing = required.filter((name) => !sections.has(name));
  if (missing.length > 0) {
    throw new Error(`Missing required section(s): ${missing.join(", ")}.`);
  }
  return sections;
}

function normalizeHexColor(value) {
  const hex = value.trim().replace(/^#/, "");
  if (/^[\da-f]{3}$/i.test(hex)) {
    return `#${[...hex].map((part) => `${part}${part}`).join("").toUpperCase()}`;
  }
  if (/^[\da-f]{6}$/i.test(hex)) return `#${hex.toUpperCase()}`;
  return null;
}

function parseColors(section) {
  const plainText = htmlToText(section);
  const candidates = [...plainText.matchAll(/#([\da-z]{3,8})\b/gi)].map((match) => match[1]);
  if (candidates.length === 0) throw new Error("Approved brand colors must include at least one hex color.");

  const colors = candidates.map((candidate) => normalizeHexColor(candidate));
  if (colors.some((color) => !color)) {
    throw new Error("Approved brand colors contain an invalid hex value.");
  }
  return [...new Set(colors)];
}

function extractTableRows(section) {
  const rows = [];
  for (const rowMatch of section.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr\s*>/gi)) {
    const cells = [...rowMatch[1].matchAll(/<(?:th|td)\b[^>]*>([\s\S]*?)<\/(?:th|td)\s*>/gi)]
      .map((cell) => htmlToText(cell[1]).replace(/\s*\|\s*$/, "").trim());
    if (cells.length > 0) rows.push(cells);
  }
  return rows;
}

function parseDimensions(section) {
  const rows = extractTableRows(section);
  const headerIndex = rows.findIndex((row) => {
    const headers = row.map((cell) => cell.toLowerCase().replace(/\s*\(px\)/g, "").trim());
    return headers.includes("platform") && headers.includes("width") && headers.includes("height");
  });
  if (headerIndex < 0) {
    throw new Error("Platform image dimensions must use a table with Platform, Width (px), and Height (px) columns.");
  }

  const headers = rows[headerIndex].map((cell) => cell.toLowerCase().replace(/\s*\(px\)/g, "").trim());
  const platformIndex = headers.indexOf("platform");
  const widthIndex = headers.indexOf("width");
  const heightIndex = headers.indexOf("height");
  const channelSpecs = {};

  for (const cells of rows.slice(headerIndex + 1)) {
    if (cells.length <= Math.max(platformIndex, widthIndex, heightIndex)) continue;
    const platform = cells[platformIndex].trim().toLowerCase();
    const widthText = cells[widthIndex].trim().replace(/\s*px$/i, "");
    const heightText = cells[heightIndex].trim().replace(/\s*px$/i, "");
    if (!platform || !/^\d+$/.test(widthText) || !/^\d+$/.test(heightText)) {
      throw new Error("Every platform dimension row needs a platform key and positive whole-number width and height.");
    }
    const width = Number(widthText);
    const height = Number(heightText);
    if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width <= 0 || height <= 0) {
      throw new Error("Platform dimensions must be positive whole numbers.");
    }
    if (channelSpecs[platform]) throw new Error(`The ${platform} platform appears more than once.`);
    channelSpecs[platform] = { width, height };
  }

  if (Object.keys(channelSpecs).length === 0) {
    throw new Error("Platform image dimensions must include at least one platform row.");
  }
  return channelSpecs;
}

function cleanListItem(value) {
  return value
    .replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "")
    .trim()
    .replace(/^[\s"'“”‘’]+|[\s"'“”‘’]+$/g, "")
    .trim();
}

function parseListSection(section, label) {
  const listItems = [...section.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li\s*>/gi)]
    .map((item) => cleanListItem(htmlToText(item[1])))
    .filter(Boolean);
  const items = listItems.length > 0
    ? listItems
    : htmlToText(section).split("\n").map(cleanListItem).filter(Boolean);

  if (items.length === 0) throw new Error(`${label} must contain at least one item or the word "None".`);
  if (items.length === 1 && /^(?:none|n\/a|not applicable)$/i.test(items[0])) return [];
  if (items.some((item) => /^(?:none|n\/a|not applicable)$/i.test(item))) {
    throw new Error(`${label} cannot mix "None" with listed items.`);
  }
  return [...new Set(items)];
}

function parseMinimumContrast(section) {
  const text = htmlToText(section);
  const ratioMatch = text.match(/(\d+(?:\.\d+)?)\s*:\s*1\b/)
    || text.match(/minimum(?:\s+contrast)?(?:\s+ratio)?\s*(?::|=|is)?\s*(\d+(?:\.\d+)?)/i);
  const ratio = ratioMatch ? Number(ratioMatch[1]) : NaN;
  if (!Number.isFinite(ratio) || ratio < 1 || ratio > 21) {
    throw new Error("Contrast Requirements must state a minimum contrast ratio from 1:1 through 21:1.");
  }
  return ratio;
}

/** Parse the published Confluence storage-format body into the engine's BrandRules shape. */
export function parseBrandRulesFromStorage(storage, sourcePageTitle = RULEBOOK_TITLE) {
  if (typeof storage !== "string" || !storage.trim()) {
    throw new Error("The Confluence page has no published storage-format body.");
  }

  const sections = extractSections(storage);
  return {
    approvedHexColors: parseColors(sections.get("colors")),
    maxColorDistance: DEFAULT_BRAND_RULES.maxColorDistance,
    channelSpecs: parseDimensions(sections.get("dimensions")),
    bannedPhrases: parseListSection(sections.get("bannedPhrases"), "Banned Legal Phrases"),
    requiredDisclaimers: parseListSection(sections.get("requiredDisclaimers"), "Required Disclaimers"),
    minimumContrastRatio: parseMinimumContrast(sections.get("contrast")),
    sourcePageTitle: sourcePageTitle.trim() || RULEBOOK_TITLE
  };
}

function makeFallbackRules(logger, reason) {
  logger?.warn?.(`[BrandProof] Using default rules; live Confluence rules are unavailable (${reason}).`);
  return {
    ...DEFAULT_BRAND_RULES,
    approvedHexColors: [...DEFAULT_BRAND_RULES.approvedHexColors],
    channelSpecs: Object.fromEntries(
      Object.entries(DEFAULT_BRAND_RULES.channelSpecs).map(([channel, dimensions]) => [channel, { ...dimensions }])
    ),
    bannedPhrases: [...DEFAULT_BRAND_RULES.bannedPhrases],
    requiredDisclaimers: [...DEFAULT_BRAND_RULES.requiredDisclaimers],
    minimumContrastRatio: DEFAULT_BRAND_RULES.minimumContrastRatio ?? 3.0,
    sourcePageTitle: FALLBACK_SOURCE_TITLE
  };
}

async function requestRulebookPage(pageId) {
  return api.asUser().requestConfluence(
    route`/wiki/api/v2/pages/${pageId}?body-format=storage&status=current`
  );
}

/**
 * Fetch the configured published rulebook on every call. The page ID makes
 * selection deterministic when multiple pages share a title. Tests may inject
 * requestPage; production uses Forge's authenticated Confluence API as the
 * current Jira user, so page and space view permissions are honored.
 */
export async function getActiveBrandRules({
  pageId = process.env.BRANDPROOF_RULEBOOK_PAGE_ID,
  requestPage = requestRulebookPage,
  logger = console
} = {}) {
  if (!pageId || !/^\d+$/.test(String(pageId))) {
    return makeFallbackRules(logger, "BRANDPROOF_RULEBOOK_PAGE_ID is missing or invalid");
  }

  try {
    const response = await requestPage(String(pageId));
    if (!response?.ok) {
      const status = response?.status ?? "unknown";
      return makeFallbackRules(logger, `Confluence returned HTTP ${status}`);
    }

    const page = await response.json();
    if (!page || String(page.id) !== String(pageId)) {
      return makeFallbackRules(logger, "the configured page ID did not match the returned page");
    }
    if (page.status && String(page.status).toLowerCase() !== "current") {
      return makeFallbackRules(logger, "the configured rulebook page is not published");
    }
    if (page.title?.trim() !== RULEBOOK_TITLE) {
      return makeFallbackRules(logger, `the configured page title must be "${RULEBOOK_TITLE}"`);
    }

    return parseBrandRulesFromStorage(page.body?.storage?.value, page.title);
  } catch (error) {
    const reason = error?.name || "Confluence request or rule parsing failed";
    return makeFallbackRules(logger, reason);
  }
}
