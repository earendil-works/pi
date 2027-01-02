// Section 7 of the acceptance list: pictures of the same places in the same chats, a candidate's beside a yardstick's, pixel by pixel. The
// yardstick is taken twice first: what differs between its own two pictures isn't repeatable and is left out, and said.
//
//   node accept-looks.mjs --list sail --query answerRows=blocks --against 1.13          on the bench
//   node accept-looks.mjs --app <hash> --against c90884f1b3                            the app itself
//   --engines webkit,chromium   --places 12   --quick (two places, two looks)   --jobs 4   --out <folder for the pictures that differ>

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { differ, readPng, writePng } from "./accept/png.mjs";
import { appTarget, benchTarget } from "./accept/targets.mjs";
import { wheel } from "./accept/watch.mjs";

const { values } = parseArgs({
	options: {
		list: { type: "string" },
		app: { type: "string" },
		query: { type: "string", default: "" },
		against: { type: "string" },
		"against-query": { type: "string", default: "" },
		engines: { type: "string", default: "webkit,chromium" },
		places: { type: "string", default: "12" },
		quick: { type: "boolean", default: false },
		jobs: { type: "string", default: "4" },
		port: { type: "string", default: process.env.PORT ?? "4950" },
		out: { type: "string", default: "/home/badlogic/scratch/accept/looks" },
	},
});
const of = (name, query) => (values.app === undefined ? benchTarget(name, query, `http://127.0.0.1:${values.port}`) : appTarget(name));
const candidate = of(values.app ?? values.list, values.query);
const yardstick = of(values.against, values["against-query"]);
const PLACES = values.quick ? 2 : Number(values.places);
/** Short, middle and long; no answer is written while pictures are taken. */
const CHATS = { short: { chat: 45, mix: "mixed" }, middle: { chat: 450, mix: "mixed" }, long: { chat: 2250, mix: "mixed" } };
const LOOKS = [
	["desk light 1x", { width: 1280, height: 900, scale: 1, dark: false }],
	["desk dark 2x", { width: 1280, height: 900, scale: 2, dark: true }],
	["phone light 2x", { width: 390, height: 844, scale: 2, dark: false }],
	["phone dark 1x", { width: 390, height: 844, scale: 1, dark: true }],
	...(values.quick
		? []
		: [
				["desk light 2x", { width: 1280, height: 900, scale: 2, dark: false }],
				["desk dark 1x", { width: 1280, height: 900, scale: 1, dark: true }],
				["phone light 1x", { width: 390, height: 844, scale: 1, dark: false }],
				["phone dark 2x", { width: 390, height: 844, scale: 2, dark: true }],
			]),
].slice(0, values.quick ? 2 : 8);

/** Brings message `n` from the end to the view's upper third by the list's own scrolling and answers where it is; `undefined`: there is none. */
async function goTo(page, n) {
	for (let tries = 0; tries < 400; tries++) {
		const top = await page.evaluate((n) => {
			const messages = [...document.querySelectorAll('[data-row-key^="e:"]')];
			const row = messages.at(-1 - n);
			if (row === undefined || messages.length < n + 2) return document.querySelector('[data-transcript-edge="start"]') === null ? null : undefined;
			const list = [...document.querySelectorAll("[data-transcript-scroller]")].find((each) => each.clientHeight > 0);
			const off = row.getBoundingClientRect().top - window.bench.area.top - 90;
			const before = list.scrollTop;
			if (Math.abs(off) >= 1) list.scrollBy({ top: off, behavior: "instant" });
			return Math.abs(off) < 1 || list.scrollTop === before ? "there" : "moving";
		}, n);
		if (top === undefined) return undefined;
		if (top === "there") return true;
		if (top === null)
			await page.evaluate(() => {
				const list = [...document.querySelectorAll("[data-transcript-scroller]")].find((each) => each.clientHeight > 0);
				list.scrollBy({ top: -2 * list.clientHeight, behavior: "instant" });
			});
		await page.waitForTimeout(top === null ? 120 : 60);
	}
	return undefined;
}

/** The pictures of one chat in one look: by place, and right after a throw at the last. */
async function pictures(target, engine, chat, view) {
	const opened = await target.open(engine, view, { ...CHATS[chat], stream: false, mid: undefined, answer: 800 });
	const { page } = opened;
	const shots = new Map();
	try {
		await page.evaluate(() => document.fonts.ready);
		await page.waitForTimeout(1200);
		const messages = { short: 8, middle: 70, long: 110 }[chat];
		for (let place = 0; place < PLACES; place++) {
			const n = Math.round(((messages - 2) * place) / Math.max(1, PLACES - 1));
			if ((await goTo(page, n)) === undefined) break;
			await page.mouse.move(1, view.height - 2);
			await page.waitForTimeout(700);
			if ((await goTo(page, n)) === undefined) break;
			await page.waitForTimeout(250);
			shots.set(`place ${place + 1}`, await shot(page, n));
		}
		// A throw, then a second's rest.
		// Beside the column on a desk; on a phone there is no beside.
		await page.mouse.move(await page.evaluate(() => window.bench.area.left + 14), view.height / 2);
		await wheel(page, 700, 12);
		await page.mouse.move(1, view.height - 2);
		await page.waitForTimeout(1000);
		const near = await page.evaluate(() => {
			const messages = [...document.querySelectorAll('[data-row-key^="e:"]')];
			const at = messages.findIndex((each) => each.getBoundingClientRect().top > window.bench.area.top);
			return at === -1 ? undefined : messages.length - 1 - at;
		});
		if (near !== undefined) {
			await goTo(page, near);
			await page.waitForTimeout(100);
			shots.set("after a throw", { ...(await shot(page, near)), n: near });
		}
	} finally {
		await opened.close();
	}
	return shots;
}

/** The column from message `n`'s upper edge down: the same words in both, whatever the page around them. */
async function shot(page, n) {
	const box = await page.evaluate((n) => {
		const row = [...document.querySelectorAll('[data-row-key^="e:"]')].at(-1 - n);
		const { left, top, width } = row.getBoundingClientRect();
		return { x: Math.round(left), y: Math.round(top), width: Math.round(width), bottom: Math.floor(window.bench.area.bottom), of: row.textContent.slice(0, 40), part: top - Math.round(top) };
	}, n);
	const clip = { x: Math.max(0, box.x), y: Math.max(0, box.y), width: box.width, height: Math.min(560, box.bottom - box.y - 4) };
	// Animations stay: at rest none runs but those a scroll drives (the fades at the edges of code), and "disabled" would end them.
	return { png: await page.screenshot({ clip, animations: "allow", caret: "hide" }), of: box.of, part: box.part };
}

await yardstick.start();
await candidate.start();
mkdirSync(values.out, { recursive: true });
const jobs = values.engines.split(",").flatMap((engine) => Object.keys(CHATS).flatMap((chat) => LOOKS.map(([look, view]) => ({ engine, chat, look, view }))));
const results = [];
await Promise.all(
	Array.from({ length: Number(values.jobs) }, async () => {
		for (let job = jobs.shift(); job !== undefined; job = jobs.shift()) {
			const { engine, chat, look, view } = job;
			try {
				const [one, two, its] = [await pictures(yardstick, engine, chat, view), await pictures(yardstick, engine, chat, view), await pictures(candidate, engine, chat, view)];
				for (const [place, first] of one) {
					const [second, mine] = [two.get(place), its.get(place)];
					if (second === undefined || mine === undefined || mine.of !== first.of || second.of !== first.of) {
						results.push({ engine, chat, look, place, kind: "not comparable" });
						continue;
					}
					const a = readPng(first.png);
					const itself = differ(a, readPng(second.png));
					const seen = differ(a, readPng(mine.png), 0, itself.size ? itself.mask : undefined);
					const kind = !itself.size ? "not repeatable" : seen.count === 0 ? "same" : "differs";
					results.push({ engine, chat, look, place, kind, px: seen.count, most: seen.most, share: seen.count / seen.mask.length, unstable: itself.count, parts: [first.part, mine.part] });
					if (kind === "differs") {
						const name = `${engine}-${chat}-${look}-${place}`.replaceAll(" ", "_");
						writeFileSync(join(values.out, `${name}-yardstick.png`), first.png);
						writeFileSync(join(values.out, `${name}-candidate.png`), mine.png);
						const shown = Buffer.from(a.data.map((value, n) => (n % 4 === 3 ? 255 : 255 - (255 - value) / 5)));
						for (let n = 0; n < seen.mask.length; n++) if (seen.mask[n] === 1) shown.set([220, 0, 60, 255], n * 4);
						writeFileSync(join(values.out, `${name}-differs.png`), writePng({ ...a, data: shown }));
					}
				}
			} catch (error) {
				results.push({ engine, chat, look, place: "all", kind: "broke", why: String(error.message ?? error).split("\n")[0].slice(0, 160) });
			}
			console.error(`${engine} ${chat} ${look}: ${results.filter((each) => each.engine === engine && each.chat === chat && each.look === look).map(({ kind }) => kind[0]).join("")}`);
		}
	}),
);
await candidate.stop();
await yardstick.stop();

console.log(`## Looks: ${candidate.name} beside ${yardstick.name}\n\n| Engine | Chat | Look | Same | Differ (most px) | Not repeatable, not comparable, broke |\n|---|---|---|---|---|---|`);
for (const engine of values.engines.split(","))
	for (const chat of Object.keys(CHATS))
		for (const [look] of LOOKS) {
			const here = results.filter((each) => each.engine === engine && each.chat === chat && each.look === look);
			const bad = here.filter(({ kind }) => kind === "differs");
			const other = here.filter(({ kind }) => kind !== "differs" && kind !== "same");
			console.log(`| ${engine} | ${chat} | ${look} | ${here.length - bad.length - other.length} of ${here.length} | ${bad.length}${bad.length > 0 ? ` (${Math.max(...bad.map(({ px }) => px))} px, by up to ${Math.max(...bad.map(({ most }) => most))} of 255)` : ""} | ${other.length}${other[0]?.why === undefined ? "" : `: ${other[0].why}`} |`);
		}
const masked = results.filter(({ unstable }) => unstable > 0).length;
console.log(`\n${results.filter(({ kind }) => kind === "same").length} of ${results.length} the same to the pixel. In ${masked} pictures some pixels differ between two of the yardstick's own and were left out. Those that differ are in ${values.out}.`);
