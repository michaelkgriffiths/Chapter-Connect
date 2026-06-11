import { scrapeFaceDetailUrls } from "../server/kappaSigScraper";
import { decryptPassword } from "../server/salesforceSync";
import { db } from "../server/db";
import { sql } from "drizzle-orm";

async function main() {
  const url = process.argv[2] || "https://www.kappasig.net/s/detail/a1tPj00000AqyipIAB";

  const rows = await db.execute(sql`
    SELECT officer_email, encrypted_password
    FROM salesforce_credentials
    WHERE encrypted_password IS NOT NULL
    ORDER BY created_at DESC NULLS LAST
    LIMIT 1
  `);
  const row: any = (rows as any).rows?.[0] ?? (rows as any)[0];
  if (!row) {
    console.error("No salesforce_credentials row found in DB.");
    process.exit(2);
  }
  const username = row.officer_email as string;
  const password = decryptPassword(row.encrypted_password as string);
  console.log(`[test] using credentials for ${username}`);
  console.log(`[test] scraping ${url}`);

  const result = await scrapeFaceDetailUrls(username, password, [url]);
  console.log("\n=================== RESULT ===================\n");
  if (result.error) console.log("ERROR:", result.error);
  for (const d of result.details) {
    console.log(`\n--- ${d.url} ---`);
    console.log(`rowName=${d.rowName}`);
    console.log(`pageTitle=${d.pageTitle}`);
    console.log(`error=${d.error || "none"}`);
    console.log(`fields=${d.fields.length}`);
    for (const f of d.fields) {
      console.log(`  ${f.label}: ${f.value}`);
    }
    console.log(`tables=${d.tables.length}`);
  }
  process.exit(0);
}

main().catch(e => { console.error(e); process.exit(1); });
