import test from "node:test";
import assert from "node:assert/strict";
import {
  FALLBACK_SOURCE_TITLE,
  RULEBOOK_TITLE,
  getActiveBrandRules,
  parseBrandRulesFromStorage
} from "../src/confluence/ruleParser.js";
import { DEFAULT_BRAND_RULES } from "../src/contracts/types.js";
import { auditCreative } from "../src/engine/auditCreative.js";

const PAGE_ID = "987654321";
const quietLogger = { warn() {} };

function makeStorage({
  colors = ["#0052cc", "#fff"],
  dimensions = [["instagram", "1080", "1080"], ["linkedin", "1200", "628"]],
  bannedPhrases = ["100% guaranteed", "risk & reward free"],
  disclaimers = ["Terms apply"],
  contrast = "4.5:1"
} = {}) {
  const list = (items) => items.map((item) => `<li><p>${item}</p></li>`).join("");
  const dimensionRows = dimensions.map(([platform, width, height]) =>
    `<tr><td>${platform}</td><td>${width}</td><td>${height}</td></tr>`
  ).join("");
  return `
    <h1>${RULEBOOK_TITLE}</h1>
    <h2>Approved Brand Colors</h2><ul>${list(colors)}</ul>
    <h2>Platform Image Dimensions</h2>
    <table><tbody>
      <tr><th>Platform</th><th>Width (px)</th><th>Height (px)</th></tr>
      ${dimensionRows}
    </tbody></table>
    <h2>Banned Legal Phrases</h2><ul>${list(bannedPhrases)}</ul>
    <h2>Required Disclaimers</h2><ul>${list(disclaimers)}</ul>
    <h2>Contrast Requirements</h2><p>Minimum contrast ratio: ${contrast}</p>
  `;
}

function mockPageResponse({
  id = PAGE_ID,
  title = RULEBOOK_TITLE,
  status = "current",
  storage = makeStorage()
} = {}) {
  return {
    ok: true,
    status: 200,
    async json() {
      return { id, title, status, body: { storage: { value: storage } } };
    }
  };
}

function getRules(response, pageId = PAGE_ID) {
  return getActiveBrandRules({
    pageId,
    requestPage: async () => response,
    logger: quietLogger
  });
}

test("parses the full rulebook into the engine BrandRules shape", () => {
  const rules = parseBrandRulesFromStorage(makeStorage(), RULEBOOK_TITLE);
  assert.deepEqual(rules, {
    approvedHexColors: ["#0052CC", "#FFFFFF"],
    maxColorDistance: DEFAULT_BRAND_RULES.maxColorDistance,
    channelSpecs: {
      instagram: { width: 1080, height: 1080 },
      linkedin: { width: 1200, height: 628 }
    },
    bannedPhrases: ["100% guaranteed", "risk & reward free"],
    requiredDisclaimers: ["Terms apply"],
    minimumContrastRatio: 4.5,
    sourcePageTitle: RULEBOOK_TITLE
  });
});

test("fetches the configured page by ID and uses the current published rules", async () => {
  let requestedId;
  const rules = await getActiveBrandRules({
    pageId: PAGE_ID,
    requestPage: async (id) => {
      requestedId = id;
      return mockPageResponse();
    },
    logger: quietLogger
  });

  assert.equal(requestedId, PAGE_ID);
  assert.equal(rules.sourcePageTitle, RULEBOOK_TITLE);
  assert.equal(rules.bannedPhrases.includes("100% guaranteed"), true);
});

test("reads edits on each audit request without caching stale Confluence rules", async () => {
  let revision = 0;
  const requestPage = async () => {
    revision += 1;
    const storage = revision === 1
      ? makeStorage({ colors: ["#0052CC"], bannedPhrases: ["old phrase"] })
      : makeStorage({ colors: ["#12ab34"], bannedPhrases: ["new phrase"] });
    return mockPageResponse({ storage });
  };

  const firstAuditRules = await getActiveBrandRules({ pageId: PAGE_ID, requestPage, logger: quietLogger });
  const nextAuditRules = await getActiveBrandRules({ pageId: PAGE_ID, requestPage, logger: quietLogger });
  assert.deepEqual(firstAuditRules.approvedHexColors, ["#0052CC"]);
  assert.deepEqual(firstAuditRules.bannedPhrases, ["old phrase"]);
  assert.deepEqual(nextAuditRules.approvedHexColors, ["#12AB34"]);
  assert.deepEqual(nextAuditRules.bannedPhrases, ["new phrase"]);

  const firstAudit = auditCreative({
    adCopy: "old phrase",
    rules: firstAuditRules,
    sampledColorsOverride: ["#12AB34"]
  });
  const nextAudit = auditCreative({
    adCopy: "old phrase",
    rules: nextAuditRules,
    sampledColorsOverride: ["#12AB34"]
  });
  assert.equal(firstAudit.findings.some((finding) => finding.category === "copy" && finding.status === "fail"), true);
  assert.equal(firstAudit.findings.some((finding) => finding.category === "color" && finding.status === "fail"), true);
  assert.equal(nextAudit.findings.some((finding) => finding.category === "copy" && finding.status === "fail"), false);
  assert.equal(nextAudit.findings.some((finding) => finding.category === "color" && finding.status === "fail"), false);
});

test("uses an explicit no-rules marker for intentionally empty legal lists", () => {
  const rules = parseBrandRulesFromStorage(makeStorage({
    bannedPhrases: ["None"],
    disclaimers: ["None"]
  }));
  assert.deepEqual(rules.bannedPhrases, []);
  assert.deepEqual(rules.requiredDisclaimers, []);
});

test("falls back clearly when no page ID is configured and makes no API call", async () => {
  let requested = false;
  const rules = await getActiveBrandRules({
    pageId: "",
    requestPage: async () => { requested = true; },
    logger: quietLogger
  });

  assert.equal(requested, false);
  assert.equal(rules.sourcePageTitle, FALLBACK_SOURCE_TITLE);
  assert.deepEqual(rules.approvedHexColors, DEFAULT_BRAND_RULES.approvedHexColors);
  assert.equal(rules.minimumContrastRatio, 3);
});

test("falls back for an invalid page ID without making an API call", async () => {
  let requested = false;
  const rules = await getActiveBrandRules({
    pageId: "../../other-page",
    requestPage: async () => { requested = true; },
    logger: quietLogger
  });
  assert.equal(requested, false);
  assert.equal(rules.sourcePageTitle, FALLBACK_SOURCE_TITLE);
});

test("falls back when Confluence reports a missing page or a permission error", async () => {
  for (const status of [403, 404, 500]) {
    const rules = await getRules({ ok: false, status });
    assert.equal(rules.sourcePageTitle, FALLBACK_SOURCE_TITLE);
    assert.deepEqual(rules.bannedPhrases, DEFAULT_BRAND_RULES.bannedPhrases);
  }
});

test("falls back when authentication/API calls reject", async () => {
  const rules = await getActiveBrandRules({
    pageId: PAGE_ID,
    requestPage: async () => {
      const error = new Error("user cannot view Confluence");
      error.name = "NeedsAuthenticationError";
      throw error;
    },
    logger: quietLogger
  });
  assert.equal(rules.sourcePageTitle, FALLBACK_SOURCE_TITLE);
});

test("falls back when JSON is malformed or the body is absent", async () => {
  const badJson = await getActiveBrandRules({
    pageId: PAGE_ID,
    requestPage: async () => ({ ok: true, async json() { throw new SyntaxError("invalid JSON"); } }),
    logger: quietLogger
  });
  const missingBody = await getRules(mockPageResponse({ storage: "" }));
  assert.equal(badJson.sourcePageTitle, FALLBACK_SOURCE_TITLE);
  assert.equal(missingBody.sourcePageTitle, FALLBACK_SOURCE_TITLE);
});

test("rejects a page with a different title or a non-current status", async () => {
  const wrongTitle = await getRules(mockPageResponse({ title: "Old Brand Guide" }));
  const draft = await getRules(mockPageResponse({ status: "draft" }));
  assert.equal(wrongTitle.sourcePageTitle, FALLBACK_SOURCE_TITLE);
  assert.equal(draft.sourcePageTitle, FALLBACK_SOURCE_TITLE);
});

test("rejects an unexpected page ID rather than accepting a same-title page", async () => {
  const wrongId = await getRules(mockPageResponse({ id: "123456789" }));
  assert.equal(wrongId.sourcePageTitle, FALLBACK_SOURCE_TITLE);
});

test("rejects malformed rule sections, empty required fields, and invalid dimensions", () => {
  const malformedPages = [
    "<h2>Approved Brand Colors</h2><p>#0052CC</p>",
    makeStorage({ colors: [] }),
    makeStorage({ bannedPhrases: [] }),
    makeStorage({ disclaimers: [] }),
    makeStorage({ colors: ["#GGGGGG"] }),
    makeStorage({ dimensions: [["instagram", "0", "1080"]] }),
    makeStorage({ dimensions: [["instagram", "one thousand", "1080"]] }),
    makeStorage({ contrast: "minimum contrast ratio unknown" }),
    makeStorage({ contrast: "22:1" })
  ];

  for (const storage of malformedPages) {
    assert.throws(() => parseBrandRulesFromStorage(storage));
  }
});

test("duplicate platform rows are rejected rather than silently choosing one", () => {
  assert.throws(
    () => parseBrandRulesFromStorage(makeStorage({
      dimensions: [["instagram", "1080", "1080"], ["instagram", "1200", "628"]]
    })),
    /appears more than once/
  );
});

test("the audit honors a parsed minimum contrast threshold", () => {
  const rules = parseBrandRulesFromStorage(makeStorage({
    colors: ["#000000", "#FFFFFF"],
    bannedPhrases: ["None"],
    disclaimers: ["None"],
    contrast: "7:1"
  }));

  const result = auditCreative({
    adCopy: "Brand story",
    rules,
    sampledColorsOverride: ["#777777", "#FFFFFF"]
  });
  const contrastFinding = result.findings.find((finding) => finding.category === "contrast");
  assert.equal(contrastFinding.status, "warn");
  assert.match(contrastFinding.message, /requires 7:1/);
});

test("ignores inline HTML style hex colors and strips Confluence smart-quote entities", () => {
  const storage = `
    <h2>Approved Brand Colors</h2>
    <ul><li><p><span style="color: #999999;">#0052CC — Brand Blue</span></p></li></ul>
    <h2>Platform Image Dimensions</h2>
    <table><tr><th>Platform</th><th>Width (px)</th><th>Height (px)</th></tr><tr><td>instagram</td><td>1080</td><td>1080</td></tr></table>
    <h2>Banned Legal Phrases</h2>
    <ul>
      <li><p> &ldquo;super cheap&rdquo; </p></li>
      <li><p>&#8220;100% guaranteed&#8221;</p></li>
    </ul>
    <h2>Required Disclaimers</h2>
    <ul><li><p>&lsquo;Terms apply&rsquo;</p></li></ul>
    <h2>Contrast Requirements</h2>
    <p>Minimum contrast ratio: 3:1</p>
  `;
  const rules = parseBrandRulesFromStorage(storage);
  assert.deepEqual(rules.approvedHexColors, ["#0052CC"]);
  assert.deepEqual(rules.bannedPhrases, ["super cheap", "100% guaranteed"]);
  assert.deepEqual(rules.requiredDisclaimers, ["Terms apply"]);
});
