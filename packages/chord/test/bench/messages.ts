// Benchmark of rendering messages in a language (ERNDL-1320): what a page pays per message it shows. A German language
// over a host's composed catalogs (the plugin's own and a partial override pack), and per case the µs of one render:
//   - the bound `t.in(de).render` (what a plugin renders its own messages with): a text, a function with
//     `formatTime` and a constant options object (notes' `written`), and a key the override lacks (its own catalog);
//   - `renderMessage` (a message of any namespace) of the same three: the same lookup, so the same cost;
//   - `formatTime` with a constant options object and with an inline literal, inside the language: the formatter kept
//     per language and options object against one made per call (what every call with options cost before);
//   - composing the index (`composeTranslations`, at every change of the registry) of 64 plugins' own catalogs in
//     two locales and a pack overriding one of each.
// Each case: 2,000 warm runs, then 7 bursts of 10,000; the median of the bursts' µs per run (min and max beside it).
// On a checkout without `renderMessage` (origin/main before ERNDL-1320) its rows are skipped.
// Run by hand from packages/chord (not in CI), on an otherwise idle machine:
//   node --conditions=source --experimental-strip-types --expose-gc test/bench/messages.ts
import { performance } from "node:perf_hooks";
import * as chord from "../../src/index.ts";
import { createLanguage, defineMessages, formatTime, type MessageData, type Translation } from "../../src/index.ts";
import { inLanguage } from "../../src/surfaces/language.ts";
import { composeTranslations } from "../../src/surfaces/translations.ts";

const WARM = 2_000;
const BURSTS = 7;
const RUNS = 10_000;

const WRITTEN: Intl.DateTimeFormatOptions = { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" };
const notes = defineMessages("bench.notes", {
	en: {
		title: "Notes",
		empty: "No notes yet",
		written: (author: string, at: number) => `${author} · ${formatTime(at, WRITTEN)}`,
	},
	de: {
		title: "Notizen",
		empty: "Noch keine Notizen",
		written: (author, at) => `${author} · ${formatTime(at, WRITTEN)}`,
	},
});
const pack: Translation = { namespace: "bench.notes", locale: "de", messages: { title: "Notizen!" }, override: true };
const table = [
	{ plugin: "@bench/better", version: 1, value: [pack] },
	{ plugin: "@bench/notes", version: 1, value: notes.translations },
];
const de = createLanguage("de", composeTranslations(table, { report: () => {} }), () => {});
const at = Date.UTC(2026, 10, 3, 14, 5);
const messages: readonly [string, MessageData][] = [
	["a text", notes.message("title")],
	["a function with formatTime", notes.message("written", "Ada", at)],
	["a key the override lacks", notes.message("empty")],
];

/** The median, min and max µs per run of `run` over the bursts. */
function measure(run: () => unknown): { median: number; min: number; max: number } {
	for (let index = 0; index < WARM; index++) run();
	const bursts: number[] = [];
	for (let burst = 0; burst < BURSTS; burst++) {
		const start = performance.now();
		for (let index = 0; index < RUNS; index++) run();
		bursts.push(((performance.now() - start) * 1000) / RUNS);
	}
	bursts.sort((a, b) => a - b);
	return { median: bursts[Math.floor(BURSTS / 2)]!, min: bursts[0]!, max: bursts[BURSTS - 1]! };
}

/** One row: the case and its median µs per run (min-max). */
function row(name: string, run: () => unknown): void {
	const { median, min, max } = measure(run);
	console.log(`| ${name.padEnd(56)} | ${median.toFixed(3)} (${min.toFixed(3)}-${max.toFixed(3)}) |`);
}

console.log(`| ${"case".padEnd(56)} | µs per run, median (min-max) |`);
console.log(`| ${"-".repeat(56)} | --- |`);
const t = notes.in(de);
for (const [name, message] of messages) row(`t.render: ${name}`, () => t.render(message));
// Feature detection: a checkout before ERNDL-1320 has no `renderMessage`.
const render = "renderMessage" in chord ? chord.renderMessage : undefined;
if (render !== undefined)
	for (const [name, message] of messages) row(`renderMessage: ${name}`, () => render(message, de));
row("formatTime, constant options, in the language", () => inLanguage(de, () => formatTime(at, WRITTEN)));
row("formatTime, an options literal per call, in the language", () =>
	inLanguage(de, () => formatTime(at, { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" })),
);
const plugins = Array.from({ length: 64 }, (_, n) => {
	const own = defineMessages(`bench.plugin${n}`, {
		en: { title: "Title", body: "Body" },
		de: { title: "Titel", body: "Inhalt" },
	});
	return { plugin: `@bench/plugin${String(n).padStart(2, "0")}`, version: 1, value: own.translations };
});
const overrides: Translation[] = plugins.map((_, n) => ({
	namespace: `bench.plugin${n}`,
	locale: "de",
	messages: { title: "Titel!" },
	override: true,
}));
const composed = [{ plugin: "@bench/a-pack", version: 1, value: overrides }, ...plugins];
row("composeTranslations: 64 plugins in 2 locales and a pack", () =>
	composeTranslations(composed, { report: () => {} }),
);
