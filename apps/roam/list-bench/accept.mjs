// The acceptance run: every row of the judge's list (`/home/badlogic/scratch/scroll-climb/acceptance.md`) that can be run without a hand and without a Mac, over a
// list of the bench or the app itself, in WebKit 27.2 and Chromium on this machine. Each row with its count; a row that can't be run here says why.
//
//   node accept.mjs --list sail --query answerRows=blocks      a list on the bench (served at PORT, 4950)
//   node accept.mjs --app 05713c14c0                          the app at a commit (its checkout is made and built once), or a checkout's folder
//   --against <list or hash>    the same over a yardstick, beside it: what fails there too is told so
//   --engines webkit,chromium   --rows 1,2.1,6   --case "the button"   --quick (a third of it)   --jobs 6   --out file.json

import { writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { CASES, ROWS, WIDE } from "./accept/cases.mjs";
import { appTarget, benchTarget } from "./accept/targets.mjs";

const { values } = parseArgs({
	options: {
		list: { type: "string" },
		app: { type: "string" },
		query: { type: "string", default: "" },
		against: { type: "string" },
		engines: { type: "string", default: "webkit,chromium" },
		rows: { type: "string", default: "" },
		case: { type: "string", default: "" },
		quick: { type: "boolean", default: false },
		jobs: { type: "string", default: "6" },
		port: { type: "string", default: process.env.PORT ?? "4950" },
		out: { type: "string", default: "" },
	},
});
/** The cases of the quick gate: what throws or pulls a reader, once. */
const QUICK = ["older, with rests", "older, without a rest", "hard up and down, long", "hard down, 450 a second", "clear turns upward at the end", "opening in mid-answer, the files late", "the wheel begun on a line of steps"];

const of = (name) => (values.app === undefined ? benchTarget(name, values.query, `http://127.0.0.1:${values.port}`) : appTarget(name));
const targets = [of(values.app ?? values.list), ...(values.against === undefined ? [] : [of(values.against)])];
const rowsAsked = values.rows === "" ? undefined : values.rows.split(",");
const wanted = Object.entries(CASES).filter(
	([name, { row, only }]) =>
		(only === undefined || only === targets[0].kind) &&
		(rowsAsked === undefined || rowsAsked.some((each) => row === each || row.startsWith(`${each}.`))) &&
		(values.case === "" || name === values.case) &&
		(!values.quick || QUICK.includes(name)),
);

/** Everything seen: `{ target, engine, name, row, tries, seen, waits, slowWaits, told, faults, loads }`, one per run of a case. */
const runs = [];
const began = Date.now();
for (const target of targets) {
	await target.start();
	const jobs = values.engines.split(",").flatMap((engine) =>
		wanted.filter(([, each]) => each.engine === undefined || each.engine === engine).flatMap(([name, each]) => Array.from({ length: values.quick ? 1 : (each.times ?? 1) }, () => ({ engine, name, each }))),
	);
	const total = jobs.length;
	await Promise.all(
		Array.from({ length: Number(values.jobs) }, async () => {
			for (let job = jobs.shift(); job !== undefined; job = jobs.shift()) {
				const run = await once(target, job.engine, job.name, job.each);
				runs.push(run);
				const bad = run.tries.filter(({ ok }) => !ok).length;
				console.error(`${String(total - jobs.length).padStart(3)}/${total} ${target.name} ${job.engine} ${job.name}: ${run.tries.length - bad} of ${run.tries.length}${run.broke ? ` BROKE: ${run.broke}` : ""}`);
			}
		}),
	);
	await target.stop();
	// After each: a yardstick takes as long again, and a run that is ended in it has said the rest.
	if (values.out !== "") writeFileSync(values.out, JSON.stringify(runs, null, 1));
	if (target !== targets.at(-1)) {
		console.log(`The candidate alone, before its yardstick:\n`);
		report();
	}
}
report();

/** One run of a case on a page of its own. */
async function once(target, engine, name, each) {
	const run = { target: target.name, engine, name, row: each.row, tries: [], faults: [], loads: 1 };
	let opened;
	let limit;
	try {
		opened = await target.open(engine, WIDE, each.chat);
		// A page that hangs answers nothing, closing it neither.
		const late = new Promise((_, failed) => {
			limit = setTimeout(() => failed(new Error("not done after 10 minutes")), 600_000);
		});
		Object.assign(run, await Promise.race([each.run(opened), late]));
		run.loads = opened.loads();
	} catch (error) {
		run.broke = String(error.message ?? error).split("\n")[0].slice(0, 200);
	}
	clearTimeout(limit);
	run.faults = opened?.faults ?? [];
	await Promise.race([opened?.close(), new Promise((next) => setTimeout(next, 10_000))]);
	return run;
}

function report() {
	const lines = [];
	const engines = values.engines.split(",");
	const must = { passes: 0, FAILS: [], open: [] };
	for (const target of targets.filter(({ name }) => runs.some((run) => run.target === name))) {
		lines.push(`## ${target.name}`, "", `| Row | What | Limit | ${engines.join(" | ")} |`, `|---|---|---|${engines.map(() => "---|").join("")}`);
		for (const [id, what, rule] of ROWS) {
			if (rowsAsked !== undefined && !rowsAsked.some((each) => id === each || id.startsWith(`${each}.`))) continue;
			const cells = engines.map((engine) => cell(target, engine, id, rule));
			if (target === targets[0] && rule.must)
				for (const [n, each] of cells.entries()) {
					if (each.startsWith("passes") && !each.includes("fewer than")) must.passes += 1;
					else (each.startsWith("FAILS") || each.startsWith("BROKE") ? must.FAILS : must.open).push(`${id} ${engines[n]}`);
				}
			lines.push(`| ${id}${rule.must ? " MUST" : ""} | ${what} | ${rule.limit ?? ""} | ${cells.join(" | ")} |`);
		}
		lines.push("");
		const failed = runs.filter((run) => run.target === target.name && (run.broke || run.faults.length > 0 || run.tries.some(({ ok }) => !ok)));
		if (failed.length > 0) lines.push("What failed, by case:", "");
		for (const run of failed) {
			const bad = run.tries.filter(({ ok }) => !ok);
			const px = bad.slice(0, 8).map(({ px, note }) => [px, note && `(${note})`].filter((each) => each !== undefined && each !== "").join(" "));
			lines.push(`- ${run.engine}, ${run.name}${CASES[run.name].onlyHere === run.engine ? " [this WebKit only]" : ""}: ${run.broke ? `broke: ${run.broke}` : `${bad.length} of ${run.tries.length}`}${px.length > 0 ? `: ${px.join("; ")}${bad.length > 8 ? "; …" : ""}` : ""}${run.faults.length > 0 ? ` PAGE ERRORS: ${run.faults.join(" | ")}` : ""}`);
		}
		lines.push("");
	}
	lines.push(
		`MUST rows, counted per engine: ${must.passes} pass, ${must.FAILS.length} FAIL${must.FAILS.length > 0 ? ` (${must.FAILS.join(", ")})` : ""}, ${must.open.length} not run or with too few tries${must.open.length > 0 ? ` (${must.open.join(", ")})` : ""}. ${runs.length} runs in ${Math.round((Date.now() - began) / 60_000)} minutes.`,
		"Behaviour in WebKit 27.2 on Linux and Chromium: black, memory, a trackpad's glide, fingers and times of a Mac are not in it.",
	);
	console.log(lines.join("\n"));
}

/** A row's answer in one engine: passes, fails, told only, not run; each with its count. */
function cell(target, engine, id, rule) {
	if (rule.not !== undefined) return `not run here: ${rule.not}`;
	const here = runs.filter((run) => run.target === target.name && run.engine === engine);
	if (rule.every !== undefined) return everyRun(here, rule);
	const own = here.filter((run) => run.row === id && !(CASES[run.name].onlyHere === engine) && CASES[run.name].says === undefined);
	const told = here.filter((run) => run.row === id && CASES[run.name].says !== undefined);
	const aside = here.filter((run) => run.row === id && CASES[run.name].onlyHere === engine && run.tries.some(({ ok }) => !ok));
	const tries = own.flatMap((run) => run.tries);
	const broke = own.filter((run) => run.broke).length;
	const ran = own.reduce((all, { seen }) => all + (seen?.webkit ? seen.jumps.filter(({ runaway, by }) => runaway && Math.abs(by) > 2).length : 0), 0);
	const short = own.reduce((all, run) => all + (run.short ?? 0), 0);
	const extra = [
		...(ran > 0 ? [`${ran} times this WebKit ran on by itself, not so in Safari`] : []),
		...(short > 0 ? [`${short} flicks never reached the end, not counted`] : []),
		...told.map((run) => `${run.name}: ${run.told ?? `${run.tries.filter(({ ok }) => ok).length} of ${run.tries.length}`}`),
		...aside.map((run) => `${run.name}: runs away in this WebKit only`),
	];
	const more = extra.length === 0 ? "" : ` (${extra.join("; ")})`;
	const elsewhere = Object.values(CASES).find(({ row, engine: its }) => row === id && its !== undefined && its !== engine);
	if (tries.length === 0 && broke === 0 && elsewhere !== undefined) return `not run here: ${elsewhere.why}`;
	if (tries.length === 0) return `${broke > 0 ? `BROKE ${broke} times` : "not run"}${more}`;
	const good = tries.filter(({ ok }) => ok).length;
	const few = !values.quick && good === tries.length && tries.length < rule.tries ? `, fewer than ${rule.tries}` : "";
	return `${good === tries.length && broke === 0 ? "passes" : "FAILS"} ${good} of ${tries.length}${few}${broke > 0 ? `, ${broke} broke` : ""}${more}`;
}

/** What holds for every run that kept a watch. */
function everyRun(here, { every }) {
	const seen = here.flatMap((run) => (run.seen === undefined ? [] : [run.seen]));
	const sum = (name) => seen.reduce((all, each) => all + each[name], 0);
	const most = (name) => seen.reduce((top, each) => Math.max(top, each[name]), 0);
	switch (every) {
		case "bare":
		case "written":
		case "empty": {
			if (seen.length === 0) return "not run";
			const px = most({ bare: "most", written: "mostWritten", empty: "emptiest" }[every]);
			return `${sum(every) === 0 ? "passes" : "FAILS"} ${sum(every)} of ${sum("frames")} frames${px > 0 ? `, up to ${px} px` : ""}`;
		}
		case "longest":
			return seen.length === 0 ? "not run" : `${most("longest")} ms; ${sum("over50")} of ${sum("frames")} frames over 50 ms`;
		case "waits":
		case "slowWaits": {
			const waits = here.flatMap((run) => run[every] ?? []).filter(({ ended }) => ended).map(({ ms }) => ms);
			if (waits.length === 0) return here.some((run) => run[every] !== undefined) ? `passes: never held there, ${here.filter((run) => run[every] !== undefined).length} runs` : "not run";
			const over = waits.filter((ms) => ms > 300).length;
			const text = `${waits.length} waits, longest ${Math.max(...waits)} ms, ${over} over 300`;
			return every === "slowWaits" ? text : `${over === 0 ? "passes" : "FAILS"} ${text}`;
		}
		case "loads": {
			const again = here.filter(({ loads, faults }) => loads > 1 || faults.includes("THE PAGE CRASHED")).length;
			return `${again === 0 ? "passes" : "FAILS"} ${again} of ${here.length} runs`;
		}
	}
}
