// Shared officer/volunteer grouping so the chapter UI and the server-side
// vCard export always agree on which person lands in which bucket.

export const OFFICER_ORDER = ["GM", "GP", "GMC", "GS", "GT", "GUARD", "COND", "AGC"];
export const CHAPTER_VOL_ORDER = ["AA", "AAA", "AGT", "AGS", "RUSH", "FACE", "CQ"];
export const DISTRICT_VOL_ORDER = ["DGM", "ADGM"];

export interface GroupableOfficer {
  name: string;
  position?: string | null;
  email?: string | null;
  phone?: string | null;
}

export type OfficerGroupKey = "officers" | "chapter-volunteers" | "district-volunteers";

export function groupOfficers<T extends GroupableOfficer>(list: T[]): {
  officers: T[];
  chapterVolunteers: T[];
  districtVolunteers: T[];
} {
  const officerSet = new Set(OFFICER_ORDER);
  const chapterVolSet = new Set(CHAPTER_VOL_ORDER);
  const districtVolSet = new Set(DISTRICT_VOL_ORDER);
  const code = (o: GroupableOfficer) => (o.position || "").toUpperCase();
  const rank = (order: string[], c: string | null | undefined) => {
    const i = order.indexOf((c || "").toUpperCase());
    return i === -1 ? 999 : i;
  };
  const all = (list || []).filter(Boolean);

  const officers = all
    .filter((o) => officerSet.has(code(o)))
    .sort((a, b) => rank(OFFICER_ORDER, a.position) - rank(OFFICER_ORDER, b.position) || a.name.localeCompare(b.name));
  const chapterVolunteers = all
    .filter((o) => chapterVolSet.has(code(o)) || (!officerSet.has(code(o)) && !districtVolSet.has(code(o))))
    .sort((a, b) => rank(CHAPTER_VOL_ORDER, a.position) - rank(CHAPTER_VOL_ORDER, b.position) || a.name.localeCompare(b.name));
  const districtVolunteers = all
    .filter((o) => districtVolSet.has(code(o)))
    .sort((a, b) => rank(DISTRICT_VOL_ORDER, a.position) - rank(DISTRICT_VOL_ORDER, b.position) || a.name.localeCompare(b.name));

  return { officers, chapterVolunteers, districtVolunteers };
}
