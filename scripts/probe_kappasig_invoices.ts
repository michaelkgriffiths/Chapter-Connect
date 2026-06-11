import { decryptPassword } from "../server/salesforceSync";
import { db } from "../server/db";
import { sql } from "drizzle-orm";
import { launchBrowser, loginToKappaSig } from "../server/kappaSigScraper";

async function main() {
  const url = "https://www.kappasig.net/commerceContainer?to=%2Finvoices%2F&cId=001i000000yoDjaAAE&isdtp=p1";
  const rows = await db.execute(sql`SELECT officer_email, encrypted_password FROM salesforce_credentials WHERE encrypted_password IS NOT NULL ORDER BY created_at DESC NULLS LAST LIMIT 1`);
  const row: any = (rows as any).rows?.[0] ?? (rows as any)[0];

  const browser = await launchBrowser();
  const page = await browser.newPage();
  await page.setUserAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/125.0 Safari/537.36");
  await page.evaluateOnNewDocument(() => { (window as any).__name = (window as any).__name || ((fn: any) => fn); });
  await loginToKappaSig(page, row.officer_email, decryptPassword(row.encrypted_password));
  await page.goto(url, { waitUntil: "networkidle2", timeout: 60000 });
  await new Promise(r => setTimeout(r, 9000));

  const frame = page.frames().find(f => /\/commerce\?.*invoices/i.test(f.url()))!;
  const info = await frame.evaluate(() => {
    const trs = Array.from(document.querySelectorAll("tr"));
    const out: any[] = [];
    // Look at first 6 data rows with full cell HTML
    for (let i = 0; i < Math.min(trs.length, 8); i++) {
      const tr = trs[i];
      const cells = Array.from(tr.querySelectorAll("th,td"));
      out.push({
        i,
        cellCount: cells.length,
        cellTexts: cells.map(c => ((c as HTMLElement).innerText || c.textContent || "").trim()),
        cellHTMLs: cells.map(c => (c as HTMLElement).innerHTML.slice(0, 250)),
        rowAnchorCount: tr.querySelectorAll("a").length,
        firstAnchor: tr.querySelector("a") ? { text: tr.querySelector("a")!.textContent?.trim(), href: (tr.querySelector("a") as HTMLAnchorElement).href } : null,
      });
    }
    // Also count anchors with "Roster" text in whole document
    const rosters = Array.from(document.querySelectorAll("a")).filter(a => /roster/i.test(a.textContent || ""));
    return { totalTrs: trs.length, rows: out, totalRosters: rosters.length, firstRosters: rosters.slice(0, 3).map(a => ({ text: a.textContent?.trim(), href: (a as HTMLAnchorElement).href, parentTag: a.parentElement?.tagName, closestTr: a.closest("tr") ? "found" : "none" })) };
  });
  console.log(JSON.stringify(info, null, 2));
  await browser.close();
  process.exit(0);
}
main().catch(e => { console.error(e); process.exit(1); });
