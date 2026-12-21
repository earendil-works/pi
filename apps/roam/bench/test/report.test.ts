// What the compare prints at its end (`bench/compare/report.ts`): exit 0 when every deciding row is unchanged,
// improved, noisy or new; 1 when one regressed, passed its budget or was measured incompletely, or a run failed; 2 when
// one is inconclusive or gone, or nothing was compared at all (a failure wins over an open row); the table shows each
// side's median and range, the paired change with the rounds worse, and the verdict (a budget in the metric's unit,
// an incomplete row's missing rounds, a cold row marked as not deciding).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { formatRows, outcomeOf } from "../compare/report.ts";
import type { Row, Verdict } from "../compare/verdict.ts";

/** A deciding row of `verdict`, compared unless it is new or gone. */
function row(verdict: Verdict, decides = true): Row {
	const spread = { median: 100, min: 95, max: 105, rounds: 5 };
	const compared = verdict.kind !== "new" && verdict.kind !== "gone";
	return {
		bench: "planted",
		metric: `an operation (${verdict.kind})`,
		unit: "ms",
		decides,
		...(verdict.kind === "new" ? {} : { base: spread }),
		...(verdict.kind === "gone" ? {} : { head: spread }),
		...(compared ? { change: { kind: "relative", median: 0.123, worse: 5, better: 0, pairs: 5 } as const } : {}),
		verdict,
	};
}

describe("the outcome", () => {
	it("is 0 when nothing regressed, nothing is open and something was compared", () => {
		const rows = [
			row({ kind: "unchanged" }),
			row({ kind: "improved" }),
			row({ kind: "noisy" }),
			row({ kind: "new" }),
		];
		assert.equal(outcomeOf(rows, []).code, 0);
	});

	it("is 1 for a regression, a budget passed or a failed run", () => {
		assert.equal(outcomeOf([row({ kind: "regressed" })], []).code, 1);
		assert.equal(outcomeOf([row({ kind: "over budget", budget: 55 })], []).code, 1);
		const failed = outcomeOf([row({ kind: "unchanged" })], ["planted (head, round 2): exit 1"]);
		assert.equal(failed.code, 1);
		assert.ok(failed.lines.includes("FAILED: planted (head, round 2): exit 1"));
		assert.equal(outcomeOf([row({ kind: "regressed" }), row({ kind: "inconclusive" })], []).code, 1);
	});

	it("is 1 for an incomplete row, which names the rounds a side left the metric out", () => {
		const incomplete = outcomeOf([row({ kind: "incomplete", base: [], head: [2, 3] })], []);
		assert.equal(incomplete.code, 1);
		assert.ok(
			incomplete.lines.includes("INCOMPLETE: planted | an operation (incomplete) (head: no value in rounds 2, 3)"),
			incomplete.lines.join("\n"),
		);
	});

	it("is 2 for an inconclusive or gone row, or when nothing was compared", () => {
		const open = outcomeOf([row({ kind: "unchanged" }), row({ kind: "inconclusive" })], []);
		assert.equal(open.code, 2);
		assert.ok(open.lines.includes("INCONCLUSIVE: planted | an operation (inconclusive) (inconclusive)"));
		assert.equal(outcomeOf([row({ kind: "unchanged" }), row({ kind: "gone" })], []).code, 2);
		const none = outcomeOf([row({ kind: "new" })], []);
		assert.equal(none.code, 2);
		assert.ok(none.lines.includes("INCONCLUSIVE: no metric was compared against the base"));
		assert.equal(outcomeOf([], []).code, 2);
	});

	it("leaves out rows that do not decide", () => {
		const rows = [
			row({ kind: "unchanged" }),
			row({ kind: "regressed" }, false),
			row({ kind: "inconclusive" }, false),
		];
		assert.equal(outcomeOf(rows, []).code, 0);
	});
});

describe("the table", () => {
	it("shows the medians and ranges, the paired change and the verdict", () => {
		const table = formatRows([row({ kind: "regressed" }), row({ kind: "unchanged" }, false)]).split("\n");
		assert.equal(table[0], "| bench | metric | base | head | change (paired) | verdict |");
		assert.equal(
			table[2],
			"| planted | an operation (regressed) | 100 ms (95 to 105) | 100 ms (95 to 105) | +12.3 %, 5 of 5 worse | **REGRESSED** |",
		);
		assert.equal(
			table[3],
			"| planted | an operation (unchanged) | 100 ms (95 to 105) | 100 ms (95 to 105) | +12.3 %, 5 of 5 worse | unchanged (cold: does not decide) |",
		);
	});

	it("shows a budget in the metric's unit", () => {
		const over: Row = { ...row({ kind: "over budget", budget: 55 }), unit: "MiB" };
		assert.match(formatRows([over]).split("\n")[2]!, /\| \*\*OVER BUDGET\*\* \(55 MiB\) \|$/);
	});

	it("shows an absolute change in the metric's unit", () => {
		const memory: Row = {
			bench: "skeleton",
			metric: "idle worker, settled (each worker)",
			unit: "MiB",
			decides: true,
			base: { median: 30.6, min: 30.5, max: 30.7, rounds: 4 },
			head: { median: 31.5, min: 31.4, max: 31.6, rounds: 4 },
			change: { kind: "absolute", median: 0.875, worse: 4, better: 0, pairs: 4 },
			verdict: { kind: "regressed" },
		};
		assert.equal(
			formatRows([memory]).split("\n")[2],
			"| skeleton | idle worker, settled (each worker) | 30.6 MiB (30.5 to 30.7) | 31.5 MiB (31.4 to 31.6) | +0.875 MiB, 4 of 4 worse | **REGRESSED** |",
		);
	});
});
