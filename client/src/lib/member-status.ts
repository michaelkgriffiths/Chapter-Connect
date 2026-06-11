export const MEMBER_STATUS_OPTIONS = [
  { value: "good_standing", label: "Good Standing" },
  { value: "pledge", label: "Pledge" },
  { value: "academic_probation", label: "Academic Probation" },
  { value: "social_probation", label: "Social Probation" },
  { value: "suspended", label: "Suspended" },
  { value: "expelled", label: "Expelled" },
  { value: "alumni", label: "Alumni" },
  { value: "inactive", label: "Inactive" },
];

export function getStatusValue(label: string | null | undefined): string {
  if (!label) return "";
  return MEMBER_STATUS_OPTIONS.find(o => o.label === label)?.value || "";
}

export function getStatusLabel(value: string): string | null {
  if (!value) return null;
  return MEMBER_STATUS_OPTIONS.find(o => o.value === value)?.label || null;
}

export function normalizeImportedStatus(rawStatus: string | undefined): string | undefined {
  if (!rawStatus) return undefined;
  
  const lower = rawStatus.toLowerCase().trim();
  
  // Map Salesforce statuses to our dropdown values
  if (lower.includes("good standing")) return "good_standing";
  if (lower === "pledge") return "pledge";
  if (lower.includes("academic") && lower.includes("probation")) return "academic_probation";
  if (lower.includes("social") && lower.includes("probation")) return "social_probation";
  if (lower.includes("suspended")) return "suspended";
  if (lower.includes("expelled")) return "expelled";
  if (lower.includes("alumni")) return "alumni";
  if (lower.includes("inactive")) return "inactive";
  
  // Check if it already matches one of our labels or values
  const exactMatch = MEMBER_STATUS_OPTIONS.find(
    o => o.label.toLowerCase() === lower || o.value === lower
  );
  if (exactMatch) return exactMatch.value;
  
  return undefined;
}
