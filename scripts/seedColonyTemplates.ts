import { readFileSync } from "fs";
import { ObjectStorageService } from "../server/replit_integrations/object_storage/objectStorage";
import { db } from "../server/db";
import { colonyTemplates } from "../shared/schema";
import { eq } from "drizzle-orm";

const DOCX_MIME =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

// Maps each attached file to its Operational Program + clean display name.
const SEED: { file: string; program: string; name: string }[] = [
  { file: "attached_assets/Bylaws_Template_1780445064416.docx", program: "Chapter By-Laws", name: "Chapter By-Laws Template.docx" },
  { file: "attached_assets/Champion_Quest_Template_1780445064411.docx", program: "Recruitment Program", name: "Recruitment Program (Champion Quest) Template.docx" },
  { file: "attached_assets/Risk_Management_Program_Template_1780445064413.docx", program: "Risk Management Program", name: "Risk Management Program Template.docx" },
  { file: "attached_assets/Scholarship_Program_Template_1780445064418.docx", program: "Scholarship Program", name: "Scholarship Program Template.docx" },
  { file: "attached_assets/Brothers_in_Action_Program_Template_1780445064414.docx", program: "Brothers in Action Program", name: "Brothers in Action Program Template.docx" },
  { file: "attached_assets/Public_Relations_Template_1780445064417.docx", program: "Public Relations Program", name: "Public Relations Program Template.docx" },
  { file: "attached_assets/Business_Plan_Template_1780445064415.docx", program: "Business Plan", name: "Business Plan Template.docx" },
];

async function main() {
  const svc = new ObjectStorageService();
  for (const item of SEED) {
    // Skip if a template for this program already exists (idempotent re-runs).
    const existing = await db
      .select()
      .from(colonyTemplates)
      .where(eq(colonyTemplates.operationalProgram, item.program));
    if (existing.length > 0) {
      console.log(`SKIP (exists): ${item.program}`);
      continue;
    }

    const bytes = readFileSync(item.file);
    const uploadURL = await svc.getObjectEntityUploadURL();
    const objectPath = svc.normalizeObjectEntityPath(uploadURL);

    const putRes = await fetch(uploadURL, {
      method: "PUT",
      body: bytes,
      headers: { "Content-Type": DOCX_MIME },
    });
    if (!putRes.ok) {
      throw new Error(`Upload failed for ${item.file}: ${putRes.status}`);
    }

    const [row] = await db
      .insert(colonyTemplates)
      .values({
        operationalProgram: item.program,
        name: item.name,
        objectPath,
        mimeType: DOCX_MIME,
        size: bytes.length,
        uploadedBy: "seed",
      })
      .returning();
    console.log(`OK: ${item.program} -> ${row.objectPath} (${bytes.length} bytes)`);
  }
  console.log("Done.");
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
