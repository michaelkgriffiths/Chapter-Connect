import { decryptPassword } from "../server/salesforceSync";
import { db } from "../server/db";
import { sql } from "drizzle-orm";
import { launchBrowser, loginToKappaSig } from "../server/kappaSigScraper";

async function capturePage(url: string, username: string, password: string) {
  const browser = await launchBrowser();
  const page = await browser.newPage();
  await page.setUserAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/125.0 Safari/537.36");

  const bodies: { url: string; ct: string; body: string }[] = [];
  page.on("response", async (resp) => {
    try {
      const ct = (resp.headers()?.["content-type"] || "").toLowerCase();
      if (!ct.includes("json") && !ct.includes("text") && !ct.includes("javascript")) return;
      const u = resp.url();
      const txt = await resp.text();
      if (txt && txt.length < 3_000_000) bodies.push({ url: u, ct, body: txt });
    } catch {}
  });

  await loginToKappaSig(page, username, password);
  await page.goto(url, { waitUntil: "networkidle2", timeout: 45000 });
  await new Promise(r => setTimeout(r, 6000));
  // Scroll to trigger lazy load
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await new Promise(r => setTimeout(r, 3000));
  await page.evaluate(() => window.scrollTo(0, 0));
  await new Promise(r => setTimeout(r, 2000));

  const framesInfo: any[] = [];
  for (const f of page.frames()) {
    try {
      const info = await f.evaluate(() => ({
        url: location.href,
        textLen: (document.body?.innerText || "").length,
        textSample: (document.body?.innerText || "").slice(0, 1200),
        html: (document.body?.outerHTML || "").slice(0, 60000),
        anchors: Array.from(document.querySelectorAll("a")).slice(0, 60).map(a => {
          const el = a as HTMLAnchorElement;
          const attrs: Record<string, string> = {};
          for (const at of Array.from(el.attributes)) attrs[at.name] = at.value;
          return {
            href: el.href, text: (el.textContent || "").trim().slice(0, 100),
            onclick: el.getAttribute("onclick") || "", attrs,
          };
        }).filter(a => a.text),
        iframes: Array.from(document.querySelectorAll("iframe")).map(i => (i as HTMLIFrameElement).src),
      }));
      framesInfo.push(info);
    } catch {}
  }

  const innerText = await page.evaluate(() => document.body.innerText || "");
  const anchors = await page.evaluate(() =>
    Array.from(document.querySelectorAll("a[href]")).map(a => ({
      href: (a as HTMLAnchorElement).href,
      text: (a.textContent || "").trim().slice(0, 120),
    })).filter(a => a.text && a.href && !a.href.startsWith("javascript:"))
  );

  await browser.close();
  return { bodies, innerText, anchors, framesInfo };
}

async function main() {
  const url = process.argv[2];
  if (!url) { console.error("usage: probe_kappasig_pages.ts <url>"); process.exit(1); }
  const rows = await db.execute(sql`SELECT officer_email, encrypted_password FROM salesforce_credentials WHERE encrypted_password IS NOT NULL ORDER BY created_at DESC NULLS LAST LIMIT 1`);
  const row: any = (rows as any).rows?.[0] ?? (rows as any)[0];
  const r = await capturePage(url, row.officer_email, decryptPassword(row.encrypted_password));

  console.log(`\n=== INNERTEXT (${r.innerText.length} chars) ===`);
  console.log(r.innerText.slice(0, 4000));

  console.log(`\n=== ANCHORS (${r.anchors.length}) ===`);
  for (const a of r.anchors.slice(0, 200)) console.log(`  [${a.text}] -> ${a.href}`);

  console.log(`\n=== FRAMES (${r.framesInfo.length}) ===`);
  for (const f of r.framesInfo) {
    console.log(`\n  url=${f.url} textLen=${f.textLen} iframes=${JSON.stringify(f.iframes)}`);
    if (f.textLen > 240) {
      console.log(`  TEXT: ${f.textSample}`);
      console.log(`  --- ANCHOR ATTRS ---`);
      for (const a of f.anchors.slice(0, 5)) {
        console.log(`    text=${a.text}`);
        console.log(`      href=${a.href}`);
        console.log(`      onclick=${a.onclick.slice(0,300)}`);
        console.log(`      attrs=${JSON.stringify(a.attrs).slice(0,400)}`);
      }
      console.log(`  --- HTML (vimeo/youtube/iframe matches) ---`);
      const html = f.html as string;
      const matches = html.match(/(player\.vimeo[^\s"'<>]+|youtube[^\s"'<>]+|youtu\.be[^\s"'<>]+|VideoURL[^,}]*|videoUrl[^,}]*|src="[^"]*vimeo[^"]*"|src="[^"]*youtube[^"]*"|data-[a-z-]+="[^"]{8,200}")/gi);
      if (matches) for (const m of matches.slice(0,40)) console.log(`    ${m}`);
      else console.log("    (no vimeo/youtube matches in iframe HTML)");
      // Print a chunk of HTML around first anchor
      const idx = html.indexOf("Champion Quest Webinar");
      if (idx > 0) console.log(`  --- HTML SLICE @${idx} ---\n${html.slice(Math.max(0,idx-200), idx+1500)}`);
    }
  }

  console.log(`\n=== JSON BODIES SCAN ===`);
  for (const b of r.bodies) {
    const cleaned = b.body.replace(/^while\s*\(1\);?\s*/i, "").trim();
    if (!cleaned.startsWith("{") && !cleaned.startsWith("[")) continue;
    // Look for records with video-like fields
    if (!/Vimeo|YouTube|youtu\.?be|videoId|Video_?URL|VideoFileName|Training_Video|Video__c|VideoSrc|player\.vimeo/i.test(cleaned)) continue;
    console.log(`\n--- ${b.url.slice(0, 160)} (${cleaned.length} chars) ---`);
    // Walk JSON for records resembling video items
    try {
      const j = JSON.parse(cleaned);
      const found: any[] = [];
      const walk = (n: any) => {
        if (!n) return;
        if (Array.isArray(n)) { n.forEach(walk); return; }
        if (typeof n !== "object") return;
        const ks = Object.keys(n);
        const score = ks.filter(k => /video|title|name|url|category|description|thumbnail/i.test(k)).length;
        const text = JSON.stringify(n).slice(0, 400);
        if (score >= 3 && /vimeo|youtube|video/i.test(text)) {
          found.push(n);
        }
        for (const k of ks) walk(n[k]);
      };
      walk(j);
      console.log(`  matched records: ${found.length}`);
      for (const rec of found.slice(0, 12)) {
        console.log("    ", JSON.stringify(rec).slice(0, 500));
      }
    } catch (e: any) {
      console.log("  parse error:", e.message);
    }
  }
  process.exit(0);
}

main().catch(e => { console.error(e); process.exit(1); });
