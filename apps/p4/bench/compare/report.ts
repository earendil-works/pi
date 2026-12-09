// What `bench:compare` prints at its end (ERNDL-1288): the table of every metric (the base's and the head's medians
// over the rounds with their ranges, the paired change and how many rounds were worse, the verdict) and the outcome
// with its exit code: 1 when a metric regressed, passed its budget or was measured incompletely, or a run failed, 2
// when a metric stayed undecided (inconclusive, gone) or nothing was compared at all, else 0.

import type { Unit } from "../support/result.ts";
import { type Change, fails, type Row, type Spread, undecided, type Verdict } from "./verdict.ts";

/** The compare's outcome: its exit code and the lines that say why. */
export type Outcome = { readonly code: 0 | 1 | 2; readonly lines: readonly string[] };

/** The outcome of `rows` and the runs that failed (`failedRuns`, a line each). */
export function outcomeOf(rows: readonly Row[], failedRuns: readonly string[]): Outcome {
	const failed = rows.filter(fails);
	const open = rows.filter(undecided);
	const compared = rows.some((row) => row.decides && row.change !== undefined);
	const lines = [
		...failedRuns.map((run) => `FAILED: ${run}`),
		...failed.map(
			(row) => `${row.verdict.kind.toUpperCase()}: ${row.bench} | ${row.metric}${detailOf(row.verdict, row.unit)}`,
		),
		...open.map((row) => `INCONCLUSIVE: ${row.bench} | ${row.metric} (${row.verdict.kind})`),
		...(compared ? [] : ["INCONCLUSIVE: no metric was compared against the base"]),
		`${failed.length} of ${rows.length} metrics failed, ${open.length} undecided, ${failedRuns.length} runs failed`,
	];
	const code = failed.length > 0 || failedRuns.length > 0 ? 1 : open.length > 0 || !compared ? 2 : 0;
	return { code, lines };
}

/** `rows` as a Markdown table. */
export function formatRows(rows: readonly Row[]): string {
	const lines = [
		"| bench | metric | base | head | change (paired) | verdict |",
		"| --- | --- | --- | --- | --- | --- |",
	];
	for (const row of rows) {
		const base = row.base === undefined ? "" : formatSpread(row.base, row.unit);
		const head = row.head === undefined ? "" : formatSpread(row.head, row.unit);
		const change = row.change === undefined ? "" : formatChange(row.change, row.unit);
		const verdict = row.decides ? formatVerdict(row) : `${verdictText(row)} (cold: does not decide)`;
		lines.push(`| ${row.bench} | ${row.metric} | ${base} | ${head} | ${change} | ${verdict} |`);
	}
	return lines.join("\n");
}

/** A deciding row's verdict; a failed or open one in capitals, so it stands out. */
function formatVerdict(row: Row): string {
	switch (row.verdict.kind) {
		case "regressed":
		case "over budget":
		case "incomplete":
		case "inconclusive":
		case "gone":
			return `**${row.verdict.kind.toUpperCase()}**${detailOf(row.verdict, row.unit)}`;
		case "noisy":
		case "improved":
		case "unchanged":
		case "new":
			return verdictText(row);
	}
}

/** `row`'s verdict in words: `over budget (55 MiB)`, `incomplete (head: no value in rounds 2, 3)`. */
function verdictText(row: Row): string {
	return row.verdict.kind === "noisy"
		? "better, rounds disagree"
		: `${row.verdict.kind}${detailOf(row.verdict, row.unit)}`;
}

/** What a verdict adds to its kind: the budget in the metric's unit, the rounds an incomplete row lacks. */
function detailOf(verdict: Verdict, unit: Unit): string {
	switch (verdict.kind) {
		case "over budget":
			return ` (${number(verdict.budget)}${unitText(unit)})`;
		case "incomplete": {
			const sides = [
				verdict.base.length > 0 ? `base: no value in rounds ${verdict.base.join(", ")}` : "",
				verdict.head.length > 0 ? `head: no value in rounds ${verdict.head.join(", ")}` : "",
			];
			return ` (${sides.filter((side) => side !== "").join("; ")})`;
		}
		case "regressed":
		case "improved":
		case "unchanged":
		case "inconclusive":
		case "noisy":
		case "new":
		case "gone":
			return "";
	}
}

/** `622 ms (613 to 745)`: the median of the round medians and their range. */
function formatSpread(value: Spread, unit: Unit): string {
	const range = value.rounds === 1 ? "" : ` (${number(value.min)} to ${number(value.max)})`;
	return `${number(value.median)}${unitText(unit)}${range}`;
}

/** `+12.3 %, 5 of 5 worse` (a share of the base) or `+0.87 MiB, 4 of 5 worse` (an amount). */
function formatChange(change: Change, unit: Unit): string {
	const shown =
		change.kind === "relative" ? `${signed(change.median * 100, 1)} %` : `${signed(change.median)}${unitText(unit)}`;
	return `${shown}, ${change.worse} of ${change.pairs} worse`;
}

/** ` ms`, ` MiB`; nothing for a count. */
function unitText(unit: Unit): string {
	return unit === "count" ? "" : ` ${unit}`;
}

/** `value` with its sign, with `digits` decimals, else as `number` shows it. */
function signed(value: number, digits?: number): string {
	const text = digits === undefined ? number(value) : value.toFixed(digits);
	return value > 0 ? `+${text}` : text;
}

/** `value` with the digits its size needs: three significant ones below 100, else none. */
function number(value: number): string {
	if (!Number.isFinite(value)) return String(value);
	if (Number.isInteger(value) || Math.abs(value) >= 100) return value.toFixed(0);
	return value.toPrecision(3);
}
