export const POSITION_MAPPINGS: Record<string, string> = {
  "grand master": "GM",
  "grand master- undergraduate/chapter": "GM",
  "grand procurator": "GP",
  "grand procurator- undergraduate/chapter": "GP",
  "grand master of ceremonies": "GMC",
  "grand master of ceremonies- undergraduate/chapter": "GMC",
  "grand scribe": "GS",
  "grand scribe- undergraduate/chapter": "GS",
  "grand treasurer": "GT",
  "grand treasurer- undergraduate/chapter": "GT",
  "alumnus advisor": "AA",
  "assistant alumnus advisor": "AAA",
  "district grand master": "DGM",
  "assistant district grand master": "ADGM",
  "conductor": "COND",
  "assistant grand treasurer": "AGT",
  "assistant grand scribe": "AGS",
  "champion quest (rush) chairman": "RUSH",
  "champion quest chairman": "RUSH",
  "rush chairman": "RUSH",
  "a greater cause chair": "AGC",
  "a greater cause chairman": "AGC",
};

export const DISTRICT_POSITIONS = ["DGM", "ADGM"];
export const COMMISSIONER_POSITIONS = ["COMM", "DCOMM", "CMEM"];
export const CHAPTER_POSITIONS = ["AA", "AAA", "GM", "GP", "GMC", "GS", "GT", "COND", "AGT", "AGS", "RUSH", "AGC"];

export function normalizePositionName(office: string): string {
  return office
    .toLowerCase()
    .trim()
    .replace(/\s*[-–—]\s*/g, "- ")
    .replace(/\s+/g, " ")
    // Strip kappasig.net trailing org tags like "- Undergraduate/Chapter",
    // "- Chapter", "- Alumni", "- District". Done last so any prior matching
    // (substring, exact) sees the bare position name.
    .replace(/-\s*(undergraduate\/chapter|undergraduate|chapter|alumni|district)\b.*$/i, "")
    .trim();
}

export function mapOfficeToPosition(office: string): string | null {
  const normalized = normalizePositionName(office);
  return POSITION_MAPPINGS[normalized] || null;
}

export interface ParsedOfficerRow {
  name: string;
  email: string;
  phone: string;
  office: string;
  organization: string;
  mappedPosition: string | null;
  isDistrictOfficer: boolean;
  error?: string;
}

export function normalizeChapterName(name: string): string {
  return name
    .toLowerCase()
    .trim()
    .replace(/-/g, " ")
    .replace(/[^\w\s]/g, "")
    .replace(/\s+/g, " ")
    .replace(/\s*(chapter|colony|kappa sigma)\s*/gi, " ")
    .trim();
}

export function parseOfficerTSV(content: string): ParsedOfficerRow[] {
  const lines = content.trim().split("\n").filter(line => line.trim());
  if (lines.length === 0) return [];

  // Filter out header lines - either single-column header rows or a traditional tab-separated header
  const dataLines = lines.filter(line => {
    const parts = line.split("\t").map(p => p.trim());
    // Skip lines that are just a single word (likely header column names)
    if (parts.length === 1) {
      const singleWord = parts[0].toLowerCase();
      if (["name", "email", "preferred phone", "phone", "office", "organization", "chapter", "position"].includes(singleWord)) {
        return false;
      }
    }
    // Skip traditional tab-separated headers
    const headerCheck = line.toLowerCase();
    if (headerCheck.includes("name") && (headerCheck.includes("email") || headerCheck.includes("phone") || headerCheck.includes("office"))) {
      return false;
    }
    return true;
  });
  
  if (dataLines.length === 0) return [];

  return dataLines.map((line) => {
    const parts = line.split("\t").map((p) => p.trim());
    const [name = "", email = "", phone = "", office = "", organization = ""] = parts;

    const mappedPosition = mapOfficeToPosition(office);
    const isDistrictOfficer = !organization && mappedPosition !== null && DISTRICT_POSITIONS.includes(mappedPosition);

    let error: string | undefined;
    if (!name) {
      error = "Missing name";
    } else if (!mappedPosition) {
      error = `Unknown position: ${office}`;
    } else if (!organization && !isDistrictOfficer) {
      error = "Missing chapter for non-district position";
    }

    return {
      name,
      email,
      phone,
      office,
      organization,
      mappedPosition,
      isDistrictOfficer,
      error,
    };
  }).filter(row => row.name);
}
