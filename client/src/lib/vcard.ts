import { buildVCards, type VCardContact } from "@shared/vcard";

export { buildVCard, buildVCards, type VCardContact } from "@shared/vcard";

export function downloadVCards(contacts: VCardContact[], filename: string): void {
  const content = buildVCards(contacts);
  // Use a data: URI rather than a blob: URL. On iOS Safari, blob downloads of a
  // multi-card .vcf are opened inline and only the FIRST contact gets imported.
  const href = `data:text/vcard;charset=utf-8,${encodeURIComponent(content)}`;
  const a = document.createElement("a");
  a.href = href;
  a.download = filename.endsWith(".vcf") ? filename : `${filename}.vcf`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}
