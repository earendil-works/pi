// What hands said of the lists: each "it jumped", "it went black" and the words written, from `reports/`, oldest first.
// `node reports.mjs [--since 2027-01-02T09:00] [--json]` (`REPORTS` for another folder; times are UTC)

import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";

const { values } = parseArgs({ options: { since: { type: "string", default: "" }, json: { type: "boolean", default: false } } });
const folder = resolve(process.env.REPORTS ?? join(import.meta.dirname, "reports"));
const SAID = ["it jumped", "it went black", "his words"];
const said = [];
for (const name of readdirSync(folder)) {
	let page;
	for (const line of readFileSync(join(folder, name), "utf8").split("\n")) {
		if (line === "") continue;
		const [at, what, more] = JSON.parse(line);
		if (what === "page") page = { at, ...more };
		if (!SAID.includes(what) || page?.time === undefined) continue;
		// The press itself where the page knows it, else when it was noted.
		const time = new Date(Date.parse(page.time) + (more.at ?? at) - page.at).toISOString();
		if (time >= values.since) said.push({ time, run: name.replace(/\.jsonl$/, ""), what, page, ...more });
	}
}
said.sort((a, b) => (a.time < b.time ? -1 : 1));
if (values.json) console.log(JSON.stringify(said, null, 1));
else if (said.length === 0) console.log("nobody said anything yet");
else
	for (const { time, what, page, ...more } of said) {
		const device = /iPhone/.test(page.agent) ? "iPhone" : /Android/.test(page.agent) ? "Android" : /Macintosh/.test(page.agent) ? "Mac" : "other";
		const where = `${more.following ? "at the end, following" : `${more.atEnd} px above the end`}, ${more.state}, ${more.rows} rows of ${more.entries} entries`;
		console.log(`${time.slice(0, 19)}  ${more.list.padEnd(8)} ${device.padEnd(7)} ${what === "his words" ? `“${more.text}”${more.about === undefined ? "" : ` (about: ${more.about.what})`}` : what.toUpperCase()}`);
		console.log(`  ${where}; ${new URL(page.address).search} ${page.width}x${page.height} build ${page.commit} run ${more.run}`);
	}
