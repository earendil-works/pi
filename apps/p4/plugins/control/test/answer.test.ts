// The control plugin's answer to `apply` (`answer.ts`): the apply's record as it is, and the lines `p4 apply` prints from
// it: one per host, each failure's lines indented under its host, the step that stopped the apply, the base files that
// need a restart and a base not compared; and the restart tool's text, with the starts that died before the new server
// served.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ApplyRecord } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { applyAnswer, restartedText } from "../answer.ts";

/** A record with `fields` over one that rolled out nothing and needs nothing. */
function recordWith(fields: Partial<ApplyRecord>): ApplyRecord {
	return {
		seq: 3,
		appliedAt: ids.epochMs(1_700_000_000_000),
		steps: [],
		stopped: null,
		restartNeeded: [],
		comparison: { kind: "compared" },
		...fields,
	};
}

describe("the apply's answer", () => {
	it("is the record, with one line per host and each failure's lines indented under it", () => {
		const record = recordWith({
			steps: [
				{ name: "server", hosts: [{ kind: "reloaded", host: "server", failed: [] }] },
				{
					name: "workers",
					hosts: [
						{
							kind: "reloaded",
							host: "s1",
							failed: [
								{
									plugin: ids.pluginPath("probe"),
									lines: ['plugin "probe": its worker facet failed to build:', 'worker.ts:3:7: Expected ";"'],
								},
								{ plugin: ids.pluginPath("other"), lines: ["other: broken"] },
							],
						},
						{ kind: "stopped", host: "s2" },
						{ kind: "failed", host: "s3", lines: ["unavailable: runner: exited (code 1)"] },
					],
				},
			],
		});
		assert.deepEqual(applyAnswer(record, "p4 restart"), {
			...record,
			lines: [
				"server  server  reloaded",
				"workers  s1  failed: probe, other",
				'    plugin "probe": its worker facet failed to build:',
				'    worker.ts:3:7: Expected ";"',
				"    other: broken",
				"workers  s2  stopped",
				"workers  s3  failed",
				"    unavailable: runner: exited (code 1)",
			],
		});
	});

	it("names the step that stopped the apply, with its error's lines", () => {
		const answer = applyAnswer(
			recordWith({ stopped: { step: "web", lines: ["aborted", "the page build waited"] } }),
			"p4 restart",
		);
		assert.deepEqual(answer.stopped, { step: "web", lines: ["aborted", "the page build waited"] });
		assert.deepEqual(answer.lines, ["stopped at its web step", "    aborted", "    the page build waited"]);
	});

	it("names the base files that need a restart, and a base not compared with why", () => {
		const answer = applyAnswer(
			recordWith({
				restartNeeded: ["/p4/src/api/v1/index.ts", "/p4/src/api/v1/worker.ts"],
				comparison: { kind: "not_compared", failed: [{ base: "server", error: "Error: a syntax error" }] },
			}),
			"p4 restart",
		);
		assert.deepEqual(answer.lines, [
			"restart needed: /p4/src/api/v1/index.ts, /p4/src/api/v1/worker.ts (p4 restart applies it once the checkout is installed and built)",
			"base not compared: server: Error: a syntax error",
		]);
		// The agents' apply tool names its restart tool instead.
		assert.ok(
			applyAnswer(
				recordWith({ restartNeeded: ["/p4/src/server.ts"] }),
				"pi__control__plugins__restart",
			).lines.includes(
				"restart needed: /p4/src/server.ts (pi__control__plugins__restart applies it once the checkout is installed and built)",
			),
		);
	});
});

describe("the restart's answer", () => {
	it("says the server restarted, and the starts that died before it served with the log that says why", () => {
		assert.equal(restartedText([], "/s/logs/server.log"), "The server restarted; your run goes on.");
		assert.equal(
			restartedText(
				[
					{ at: ids.epochMs(0), exit: "exit 1" },
					{ at: ids.epochMs(1000), exit: "signal SIGKILL" },
				],
				"/s/logs/server.log",
			),
			"The server restarted, but 2 starts died before it served (exit 1 at 1970-01-01T00:00:00.000Z, signal " +
				"SIGKILL at 1970-01-01T00:00:01.000Z) and its supervisor started it again; the server's log says why: " +
				"/s/logs/server.log. Your run goes on.",
		);
	});
});
