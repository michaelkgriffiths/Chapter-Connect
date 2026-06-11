import ExcelJS from "exceljs";
import type { ChapterMember, AgcFundraiser, AgcContribution } from "@shared/schema";

function fmtDate(d: Date | string | null | undefined): string {
  if (!d) return "";
  const date = typeof d === "string" ? new Date(d) : d;
  if (isNaN(date.getTime())) return "";
  return date.toISOString().slice(0, 10);
}

function autoSizeColumns(sheet: ExcelJS.Worksheet) {
  sheet.columns.forEach((col) => {
    let max = 10;
    col.eachCell?.({ includeEmpty: true }, (cell) => {
      const len = cell.value == null ? 0 : String(cell.value).length;
      if (len > max) max = len;
    });
    col.width = Math.min(max + 2, 60);
  });
}

function styleHeader(sheet: ExcelJS.Worksheet) {
  const header = sheet.getRow(1);
  header.font = { bold: true, color: { argb: "FFFFFFFF" } };
  header.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1A5632" } };
  header.alignment = { vertical: "middle" };
  sheet.views = [{ state: "frozen", ySplit: 1 }];
}

/**
 * Build an .xlsx workbook listing every PNM on the chapter roster with their
 * contact info and recruiting metadata. `allMembers` is used to resolve the
 * "Referred By" self-reference into a readable name.
 */
export async function buildPnmWorkbook(
  chapterName: string,
  allMembers: ChapterMember[],
): Promise<Buffer> {
  const byId = new Map<number, ChapterMember>();
  for (const m of allMembers) byId.set(m.id, m);
  const pnms = allMembers.filter((m) => m.memberType === "pnm");

  const wb = new ExcelJS.Workbook();
  wb.creator = "District Portal";
  wb.created = new Date();
  const sheet = wb.addWorksheet("PNMs");

  sheet.columns = [
    { header: "Name", key: "name" },
    { header: "Email", key: "email" },
    { header: "Phone", key: "phone" },
    { header: "Status", key: "status" },
    { header: "Probability (1-5)", key: "probability" },
    { header: "Code of Conduct Complete", key: "coc" },
    { header: "Ritual Certificates", key: "ritual" },
    { header: "Referred By", key: "referredBy" },
    { header: "Added", key: "created" },
  ];

  for (const p of pnms) {
    const ref = p.referredByMemberId != null ? byId.get(p.referredByMemberId) : undefined;
    sheet.addRow({
      name: p.name,
      email: p.email || "",
      phone: p.phone || "",
      status: p.status || "",
      probability: p.pnmProbability ?? "",
      coc: p.codeOfConductComplete == null ? "" : p.codeOfConductComplete ? "Yes" : "No",
      ritual: p.ritualCertificates ?? "",
      referredBy: ref?.name || "",
      created: fmtDate(p.createdAt as any),
    });
  }

  styleHeader(sheet);
  autoSizeColumns(sheet);
  const buf = await wb.xlsx.writeBuffer();
  return Buffer.from(buf);
}

/**
 * Build an .xlsx workbook for a chapter's AGC (A Greater Cause) data:
 *  - "Fundraisers" sheet: one row per fundraiser/event with goals + totals.
 *  - "Contributions" sheet: one row per person entry (hours + dollars).
 */
export async function buildAgcWorkbook(
  chapterName: string,
  fundraisers: AgcFundraiser[],
  contributionsByFundraiser: Map<number, AgcContribution[]>,
  membersById: Map<number, ChapterMember>,
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "District Portal";
  wb.created = new Date();

  // ---- Fundraisers sheet ----
  const fSheet = wb.addWorksheet("Fundraisers");
  fSheet.columns = [
    { header: "Fundraiser / Event", key: "name" },
    { header: "Description", key: "description" },
    { header: "Military Heroes", key: "military" },
    { header: "Goal Hours", key: "goalHours" },
    { header: "Goal Amount ($)", key: "goalAmount" },
    { header: "Status", key: "status" },
    { header: "Total Hours", key: "totalHours" },
    { header: "Total Raised ($)", key: "totalAmount" },
    { header: "# Contributors", key: "contributors" },
    { header: "# Entries", key: "entries" },
    { header: "Created By", key: "createdBy" },
    { header: "Created", key: "created" },
  ];

  let grandHours = 0;
  let grandAmount = 0;

  for (const f of fundraisers) {
    const contribs = contributionsByFundraiser.get(f.id) || [];
    const totalHours = contribs.reduce((s, c) => s + (c.hours || 0), 0);
    const totalAmount = contribs.reduce((s, c) => s + (c.amountRaised || 0), 0);
    const contributorIds = new Set(contribs.map((c) => c.chapterMemberId));
    grandHours += totalHours;
    grandAmount += totalAmount;
    fSheet.addRow({
      name: f.name,
      description: f.description || "",
      military: f.isMilitaryHeroes ? "Yes" : "No",
      goalHours: f.goalHours ?? "",
      goalAmount: f.goalAmount ?? "",
      status: f.isActive ? "Open" : "Closed",
      totalHours,
      totalAmount,
      contributors: contributorIds.size,
      entries: contribs.length,
      createdBy: f.createdBy || "",
      created: fmtDate(f.createdAt as any),
    });
  }

  const totalRow = fSheet.addRow({
    name: "TOTAL",
    totalHours: grandHours,
    totalAmount: grandAmount,
  });
  totalRow.font = { bold: true };

  styleHeader(fSheet);
  autoSizeColumns(fSheet);

  // ---- Contributions sheet (one row per person entry) ----
  const cSheet = wb.addWorksheet("Contributions");
  cSheet.columns = [
    { header: "Fundraiser / Event", key: "fundraiser" },
    { header: "Member Name", key: "name" },
    { header: "Member Email", key: "email" },
    { header: "Member Phone", key: "phone" },
    { header: "Member Type", key: "type" },
    { header: "Hours", key: "hours" },
    { header: "Amount Raised ($)", key: "amount" },
    { header: "Note", key: "note" },
    { header: "Recorded By", key: "recordedBy" },
    { header: "Date", key: "date" },
  ];

  for (const f of fundraisers) {
    const contribs = contributionsByFundraiser.get(f.id) || [];
    for (const c of contribs) {
      const m = membersById.get(c.chapterMemberId);
      cSheet.addRow({
        fundraiser: f.name,
        name: m?.name || `Member #${c.chapterMemberId}`,
        email: m?.email || "",
        phone: m?.phone || "",
        type: m?.memberType || "",
        hours: c.hours || 0,
        amount: c.amountRaised || 0,
        note: c.note || "",
        recordedBy: c.recordedBy || "",
        date: fmtDate(c.createdAt as any),
      });
    }
  }

  styleHeader(cSheet);
  autoSizeColumns(cSheet);

  const buf = await wb.xlsx.writeBuffer();
  return Buffer.from(buf);
}
