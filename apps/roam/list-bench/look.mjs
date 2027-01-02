// Opens one address in WebKit or Chromium on this machine and says what the page says. For trying, not for judging.
// `node look.mjs <webkit|chromium> <query> [picture.png] [width] [height] [seconds]`

import { browser } from "./browsers.mjs";

const [which, query, picture, width = 1280, height = 860, seconds = 3] = process.argv.slice(2);
const b = await browser(which);
const page = await b.newPage({ viewport: { width: Number(width), height: Number(height) } });
page.on("console", (m) => console.log(`[${m.type()}]`, m.text().slice(0, 400)));
page.on("pageerror", (e) => console.log("[error]", String(e.stack ?? e).slice(0, 1200)));
await page.goto(`http://127.0.0.1:${process.env.PORT ?? 4950}/bench.html?${query}`);
await page.waitForFunction(() => window.bench?.ready, null, { timeout: 120_000 }).catch(() => console.log("never ready"));
await page.waitForTimeout(Number(seconds) * 1000);
console.log(JSON.stringify(await page.evaluate(() => window.bench?.marks.filter(([, what]) => !what.startsWith("older") && what !== "page"))));
console.log(JSON.stringify(await page.evaluate(() => ({ ...window.bench?.now(), elements: window.bench?.elements })), null, 1));
if (picture) await page.screenshot({ path: picture });
await b.close();
