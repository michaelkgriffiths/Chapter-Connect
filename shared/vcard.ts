export interface VCardContact {
  name: string;
  title?: string | null;
  email?: string | null;
  phone?: string | null;
  org?: string | null;
}

function escapeValue(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/\n/g, "\\n")
    .replace(/,/g, "\\,")
    .replace(/;/g, "\\;");
}

function splitName(fullName: string): { given: string; family: string } {
  const tokens = (fullName || "").trim().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return { given: "", family: "" };
  if (tokens.length === 1) return { given: tokens[0], family: "" };
  const family = tokens[tokens.length - 1];
  const given = tokens.slice(0, -1).join(" ");
  return { given, family };
}

function normalizePhone(phone: string): string {
  const trimmed = phone.trim();
  const hasPlus = trimmed.startsWith("+");
  const digits = trimmed.replace(/\D/g, "");
  if (!digits) return "";
  return hasPlus ? `+${digits}` : digits;
}

export function buildVCard(contact: VCardContact): string {
  // Deliberately NO UID line. A non-standard UID can make iOS treat each card
  // as an externally-managed (CardDAV) record and silently refuse to add it as
  // a new local contact — the "Add All Contacts does nothing" symptom. Standard
  // exports (Google Contacts, etc.) that iOS imports flawlessly omit UID, so we
  // match that exactly. Distinct names already become distinct contacts.
  const { given, family } = splitName(contact.name);
  const lines: string[] = [
    "BEGIN:VCARD",
    "VERSION:3.0",
    `N:${escapeValue(family)};${escapeValue(given)};;;`,
    `FN:${escapeValue(contact.name || "")}`,
  ];
  if (contact.org) lines.push(`ORG:${escapeValue(contact.org)}`);
  if (contact.title) lines.push(`TITLE:${escapeValue(contact.title)}`);
  if (contact.email) lines.push(`EMAIL;TYPE=INTERNET:${escapeValue(contact.email)}`);
  if (contact.phone) {
    const tel = normalizePhone(contact.phone);
    if (tel) lines.push(`TEL;TYPE=CELL:${tel}`);
  }
  lines.push("END:VCARD");
  return lines.join("\r\n");
}

export function buildVCards(contacts: VCardContact[]): string {
  // Cards are separated by CRLF and the file ends with a trailing CRLF so the
  // last card is always terminated.
  return contacts.map((c) => buildVCard(c)).join("\r\n") + "\r\n";
}
