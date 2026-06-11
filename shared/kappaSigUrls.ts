export const KAPPASIG_BASE = "https://www.kappasig.net";

export const isValidSalesforceId = (id: string | null | undefined): id is string =>
  !!id && /^[A-Za-z0-9]{15,18}$/.test(id);

export const buildRosterUrl = (sfId: string): string =>
  `${KAPPASIG_BASE}/s/sfdcpage/%2Fapex%2FChapterRoster%3F%26id%3D${sfId}`;

export const buildOfficersUrl = (sfId: string): string =>
  `${KAPPASIG_BASE}/s/sfdcpage/%2Fapex%2FChapterOfficers%3F%26id%3D${sfId}`;

export const buildVolunteersUrl = (sfId: string): string =>
  `${KAPPASIG_BASE}/s/sfdcpage/%2Fapex%2FChapterVolunteers%3F%26id%3D${sfId}`;

export const buildDashboardListUrl = (sfId: string): string =>
  `${KAPPASIG_BASE}/s/account/related/${sfId}/Chapter_Dashboards__r`;

export const buildInvoiceUrl = (sfId: string): string =>
  `${KAPPASIG_BASE}/commerceContainer?to=%2Finvoices%2F&cId=${sfId}&isdtp=p1`;

// kappasig.net Experience Cloud account record pages live at
//   /s/account/<accountId>/<urlSlug>?isdtp=p1
// e.g. /s/account/001i000000yoDjaAAE/thetarho?isdtp=p1
// Salesforce routes by record id, so the slug is cosmetic; we derive it from
// the chapter name (lowercased, alphanumeric only) to mirror the real URLs.
export const chapterAccountSlug = (name: string | null | undefined): string =>
  (name || "").toLowerCase().replace(/[^a-z0-9]+/g, "") || "chapter";

export const buildAccountSummaryUrl = (sfId: string, name?: string | null): string =>
  `${KAPPASIG_BASE}/s/account/${sfId}/${chapterAccountSlug(name)}?isdtp=p1`;

// Greek-letter chapter names on kappasig.net are always hyphenated (e.g. "Theta-Rho",
// "Epsilon-Gamma", "Theta-Prime"). User input often arrives as "Theta Rho" or
// "ThetaRho", which the kappasig.net global search does not match. Normalize
// before sending.
const GREEK_LETTERS = [
  "Alpha", "Beta", "Gamma", "Delta", "Epsilon", "Zeta", "Eta", "Theta",
  "Iota", "Kappa", "Lambda", "Mu", "Nu", "Xi", "Omicron", "Pi",
  "Rho", "Sigma", "Tau", "Upsilon", "Phi", "Chi", "Psi", "Omega",
];
// Non-Greek suffix tokens that also appear hyphenated in chapter names
// (e.g. "Theta-Prime", "Alpha-Prime"). Keep this list separate so a stray
// "Prime" by itself is not treated as a chapter root.
const GREEK_SUFFIXES = ["Prime"];
const GREEK_GROUP = GREEK_LETTERS.join("|");
const GREEK_TAIL_GROUP = [...GREEK_LETTERS, ...GREEK_SUFFIXES].join("|");
const GREEK_SPACE_RE = new RegExp(`\\b(${GREEK_GROUP})\\s+(${GREEK_TAIL_GROUP})\\b`, "gi");
const GREEK_CONCAT_RE = new RegExp(`\\b(${GREEK_GROUP})(${GREEK_TAIL_GROUP})\\b`, "gi");

export const normalizeChapterQuery = (raw: string): string => {
  let s = (raw || "").trim();
  if (!s) return s;
  // Collapse internal whitespace, then hyphenate adjacent Greek letters (and
  // recognized suffixes like "Prime") whether they appear with a space
  // ("Theta Rho", "Theta Prime") or run together ("ThetaRho", "ThetaPrime").
  s = s.replace(/\s+/g, " ");
  for (let i = 0; i < 3; i++) {
    s = s.replace(GREEK_SPACE_RE, "$1-$2").replace(GREEK_CONCAT_RE, "$1-$2");
  }
  return s;
};

export const buildKappaSigUrls = (sfId: string) => ({
  roster: buildRosterUrl(sfId),
  officers: buildOfficersUrl(sfId),
  volunteers: buildVolunteersUrl(sfId),
  dashboard: buildDashboardListUrl(sfId),
  invoice: buildInvoiceUrl(sfId),
  accountSummary: buildAccountSummaryUrl(sfId),
});
