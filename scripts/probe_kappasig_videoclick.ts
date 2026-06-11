import { decryptPassword } from "../server/salesforceSync";
import { db } from "../server/db";
import { sql } from "drizzle-orm";
import { launchBrowser, loginToKappaSig } from "../server/kappaSigScraper";

async function main() {
  const rows = await db.execute(sql`SELECT officer_email, encrypted_password FROM salesforce_credentials WHERE encrypted_password IS NOT NULL ORDER BY created_at DESC NULLS LAST LIMIT 1`);
  const row: any = (rows as any).rows?.[0] ?? (rows as any)[0];
  const username = row.officer_email;
  const password = decryptPassword(row.encrypted_password);

  const browser = await launchBrowser();
  const page = await browser.newPage();
  await page.setUserAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/125.0 Safari/537.36");
  await loginToKappaSig(page, username, password);
  await page.goto("https://www.kappasig.net/s/training-videos?Category=Volunteer_Video", { waitUntil: "networkidle2", timeout: 45000 });
  await new Promise(r => setTimeout(r, 6000));

  // Find apex iframe
  const apexFrame = page.frames().find(f => f.url().includes("/apex/VolunteerTrainingDetails"));
  if (!apexFrame) { console.error("no apex frame"); process.exit(1); }

  const titles: string[] = await apexFrame.evaluate(() =>
    Array.from(document.querySelectorAll("a[id*='MainForm:j_id10']")).map(a => (a.textContent || "").trim()).filter(Boolean)
  );
  console.log("Titles:", titles);

  for (let i = 0; i < Math.min(3, titles.length); i++) {
    console.log(`\n>>> Clicking video #${i}: ${titles[i]}`);
    // Click the link inside the iframe
    await apexFrame.evaluate((idx) => {
      const link = document.querySelector(`a#j_id0\\:MainForm\\:j_id10\\:${idx}\\:show`) as HTMLAnchorElement | null;
      link?.click();
    }, i);
    await new Promise(r => setTimeout(r, 5000));

    // Inspect updated iframe DOM
    const info = await apexFrame.evaluate(() => {
      const iframes = Array.from(document.querySelectorAll("iframe")).map(i => (i as HTMLIFrameElement).src);
      const videos = Array.from(document.querySelectorAll("video, video source")).map(v => (v as HTMLVideoElement | HTMLSourceElement).src);
      const embeds = Array.from(document.querySelectorAll("embed, object")).map(e => (e as any).src || (e as any).data);
      const html = document.body.outerHTML;
      const matches = html.match(/(https?:\/\/[^\s"'<>]*(?:vimeo|youtube|youtu\.be|s3\.amazonaws|salesforce\.com\/sfc\/p|cloudfront|.mp4|.mov)[^\s"'<>]*)/gi) || [];
      return { iframes, videos, embeds, urls: Array.from(new Set(matches)).slice(0, 30), textLen: document.body.innerText.length, textSample: document.body.innerText.slice(0, 1500) };
    });
    console.log(JSON.stringify(info, null, 2));
  }
  await browser.close();
  process.exit(0);
}
main().catch(e => { console.error(e); process.exit(1); });
