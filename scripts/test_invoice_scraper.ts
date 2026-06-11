import { decryptPassword } from "../server/salesforceSync";
import { db } from "../server/db";
import { sql } from "drizzle-orm";
import { scrapeKappaSigInvoices } from "../server/kappaSigScraper";

async function main() {
  const url = process.argv[2] || "https://www.kappasig.net/commerceContainer?to=%2Finvoices%2F&cId=001i000000yoDjaAAE&isdtp=p1";
  const rows = await db.execute(sql`SELECT officer_email, encrypted_password FROM salesforce_credentials WHERE encrypted_password IS NOT NULL ORDER BY created_at DESC NULLS LAST LIMIT 1`);
  const row: any = (rows as any).rows?.[0] ?? (rows as any)[0];
  const t0 = Date.now();
  const result = await scrapeKappaSigInvoices(row.officer_email, decryptPassword(row.encrypted_password), url);
  console.log(`took ${Date.now() - t0}ms`);
  console.log(`count=${result.invoices.length} error=${result.error || "(none)"}`);
  console.log("first 3:", JSON.stringify(result.invoices.slice(0, 3), null, 2));
  console.log("with roster:", result.invoices.filter(i => i.rosterUrl).length);
  process.exit(0);
}
main().catch(e => { console.error(e); process.exit(1); });
