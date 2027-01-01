// The control plugin's answer to `apply` (`answer.ts`): the apply's record as it is, and the lines `pi-roam apply`
// prints from it: one per host (each failed plugin as the server names it, `name (path)`), each failure's lines
// indented under its host, the step that stopped the apply, the base files that need a restart, a base not compared and
// the installs Apply left;
// and the restart tool's text, with the starts that died before the new server served; a plugin source answer's lines
// and whether it failed (`sourceAnswer`: a refusal, a failure, a pending outcome, an owed rollout, a failing host or a
// stopped step fail, and an install's requirement switch refused or owed; listed already doesn't, nor a host that
// stopped during the rollout: `recordFailed` and `outcomeUnsettled`, the contract's one rule the page reads too).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ApplyRecord, ChangeAnswer, PluginSourceKey, SourceOutcome } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { applyAnswer, manifestLines, restartedText, sourceAnswer, sourceRowLines } from "../answer.ts";
import {
	type InstallAnswer,
	outcomeUnsettled,
	recordFailed,
	type SourceRow,
	type SourcesChanged,
} from "../contract.ts";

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

describe("manifestLines", () => {
	it("says that plugin.json changed, nothing of the code", () => {
		assert.deepEqual(manifestLines([]), []);
		assert.deepEqual(manifestLines(["acme.lab", "acme.voice"]), ["plugin.json changed: acme.lab, acme.voice"]);
	});
});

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
		assert.deepEqual(applyAnswer(record, "pi-roam restart"), {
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

	it("names each failed plugin as the server names it: its manifest's name beside its Chord name", () => {
		const record = recordWith({
			steps: [
				{
					name: "server",
					hosts: [
						{
							kind: "reloaded",
							host: "server",
							failed: [{ plugin: ids.pluginPath("probe"), lines: ["broken"] }],
						},
					],
				},
			],
		});
		const named = (plugin: string) => `acme.${plugin} (${plugin})`;
		assert.deepEqual(applyAnswer(record, "pi-roam restart", named).lines, [
			"server  server  failed: acme.probe (probe)",
			"    broken",
		]);
	});

	it("names the step that stopped the apply, with its error's lines", () => {
		const answer = applyAnswer(
			recordWith({ stopped: { step: "web", lines: ["aborted", "the page build waited"] } }),
			"pi-roam restart",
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
			"pi-roam restart",
		);
		assert.deepEqual(answer.lines, [
			"restart needed: /p4/src/api/v1/index.ts, /p4/src/api/v1/worker.ts (pi-roam restart applies it once the checkout is installed and built)",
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

	it("an Apply that leaves an install says so: one line for those waiting for npm install, one for a restart of Pi", () => {
		const named = (plugin: string) => `acme.${plugin} (${plugin})`;
		const left = (waiting: string[], restart: string[]) =>
			applyAnswer(
				recordWith({ installs: { waiting: waiting.map(ids.pluginPath), restart: restart.map(ids.pluginPath) } }),
				"pi-roam restart",
				named,
			).lines;
		assert.deepEqual(
			[left(["one", "two"], ["native"]), left([], [])],
			[
				["waiting for npm install: acme.one (one), acme.two (two)", "needs a restart of Pi: acme.native (native)"],
				[],
			],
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

describe("a plugin source answer", () => {
	const source = "npm:@acme/polls" as PluginSourceKey;
	const v12 = { kind: "npm", name: "@acme/polls", version: "1.2.0" } as const;

	it("an install applied with every host reloaded: its line and the record's, not failed", () => {
		const record = recordWith({
			steps: [{ name: "server", hosts: [{ kind: "reloaded", host: "server", failed: [] }] }],
		});
		const answer: InstallAnswer = {
			kind: "installed",
			source,
			label: "npm:@acme/polls",
			outcome: { kind: "installed", artifact: v12 },
			plugins: [ids.plugin("acme.polls")],
			with: [],
			notes: [],
			rollout: { kind: "applied", record },
			switched: null,
			restartNeeded: false,
		};
		assert.deepEqual(sourceAnswer(answer, "pi-roam restart"), {
			lines: ["installed npm:@acme/polls 1.2.0", "server  server  reloaded"],
			failed: false,
		});
	});

	it("says what an install brought along after the source asked for and what it notes, and fails when one of them isn't settled", () => {
		const v10 = { ...v12, name: "@acme/votes", version: "1.0.0" } as const;
		const answer = (outcome: SourceOutcome): InstallAnswer => ({
			kind: "installed",
			source,
			label: "npm:@acme/polls",
			outcome: { kind: "installed", artifact: v12 },
			plugins: [ids.plugin("acme.polls")],
			with: [
				{
					source: "npm:@acme/votes" as PluginSourceKey,
					label: "npm:@acme/votes",
					outcome,
					plugins: [ids.plugin("acme.votes")],
				},
			],
			notes: ["npm:@acme/suite no longer holds acme.old: removed with its update"],
			rollout: { kind: "applied", record: null },
			switched: null,
			restartNeeded: false,
		});
		const gone = "npm:@acme/suite no longer holds acme.old: removed with its update";
		assert.deepEqual(sourceAnswer(answer({ kind: "installed", artifact: v10 }), "pi-roam restart"), {
			lines: ["installed npm:@acme/polls 1.2.0", "installed npm:@acme/votes 1.0.0", gone],
			failed: false,
		});
		assert.deepEqual(sourceAnswer(answer({ kind: "pending", why: "restart" }), "pi-roam restart"), {
			lines: ["installed npm:@acme/polls 1.2.0", "pending npm:@acme/votes: restart", gone],
			failed: true,
		});
	});

	it("fails on a refusal, a failure, a pending outcome, an owed rollout and a failing host; listed already doesn't", () => {
		const failedHost = recordWith({
			steps: [{ name: "server", hosts: [{ kind: "failed", host: "server", lines: ["boom"] }] }],
		});
		const of = (fields: Partial<SourcesChanged>) =>
			sourceAnswer(
				{
					kind: "changed",
					sources: [{ source, label: "npm:@acme/polls", outcome: { kind: "removed" } }],
					neededBy: [],
					rollout: { kind: "applied", record: null },
					restartNeeded: false,
					...fields,
				},
				"pi-roam restart",
			).failed;
		assert.equal(sourceAnswer({ kind: "refused", why: "no" }, "pi-roam restart").failed, true);
		assert.equal(sourceAnswer({ kind: "failed", why: "offline" }, "pi-roam restart").failed, true);
		assert.equal(sourceAnswer({ kind: "listed", source }, "pi-roam restart").failed, false);
		assert.equal(of({}), false, "a removal rolled out");
		assert.equal(of({ sources: [{ source, label: "x", outcome: { kind: "pending", why: "restart" } }] }), true);
		assert.equal(of({ rollout: { kind: "owed", record: null, why: "a host failed" } }), true);
		assert.equal(of({ rollout: { kind: "applied", record: failedHost } }), true);
	});

	// Opus, ERNDL-1737 final review (should): the page counted a stopped host as failed, the command and tools didn't.
	it("passes a rollout one of whose hosts stopped during it: the one rule every surface reads", () => {
		const stopped = recordWith({
			steps: [{ name: "workers", hosts: [{ kind: "stopped", host: "session:1" }] }],
		});
		assert.equal(recordFailed(stopped), false);
		const answer: SourcesChanged = {
			kind: "changed",
			sources: [{ source, label: "npm:@acme/polls", outcome: { kind: "removed" } }],
			neededBy: [],
			rollout: { kind: "applied", record: stopped },
			restartNeeded: false,
		};
		assert.equal(sourceAnswer(answer, "pi-roam restart").failed, false);
		assert.deepEqual(
			(["installed", "updated", "removed", "retried", "pending", "refused", "failed"] as const).filter((kind) =>
				outcomeUnsettled({ kind, why: "x", artifact: v12, from: v12, to: v12 } as SourceOutcome),
			),
			["pending", "refused", "failed"],
		);
	});

	// Opus, ERNDL-1737 5a/5b review (M2): a refused requirement switch passed as success.
	it("fails an install whose switch turning its requirements on was refused or owed, saying why", () => {
		const installed = (switched: ChangeAnswer | null) =>
			sourceAnswer(
				{
					kind: "installed",
					source,
					label: "npm:@acme/polls",
					outcome: { kind: "installed", artifact: v12 },
					plugins: [ids.plugin("acme.polls")],
					with: [],
					notes: [],
					rollout: { kind: "applied", record: null },
					switched,
					restartNeeded: false,
				},
				"pi-roam restart",
			);
		assert.deepEqual(
			installed({ kind: "refused", refusals: [{ kind: "also", off: [], on: [ids.plugin("pi.files")] }] }),
			{
				lines: ["installed npm:@acme/polls 1.2.0", "not turned on: they need pi.files on too"],
				failed: true,
			},
		);
		const owed = installed({
			kind: "owed",
			switched: [{ plugin: ids.plugin("acme.base"), on: true }],
			sources: [],
			record: null,
			why: "a host failed",
		});
		assert.equal(owed.failed, true);
		assert.ok(owed.lines.includes("not turned on everywhere yet: a host failed (Apply, or the same switch again)"));
		const delivered = installed({
			kind: "delivered",
			switched: [{ plugin: ids.plugin("acme.base"), on: true }],
			sources: [],
			record: null,
		});
		assert.deepEqual(delivered, { lines: ["installed npm:@acme/polls 1.2.0", "acme.base  on"], failed: false });
	});

	it("says an update that found nothing newer changed nothing, and doesn't fail", () => {
		const answer = sourceAnswer(
			{ kind: "changed", sources: [], neededBy: [], rollout: { kind: "none" }, restartNeeded: false },
			"pi-roam restart",
		);
		assert.deepEqual(answer, { lines: ["nothing to update"], failed: false });
	});

	it("names the plugins needing a removed one", () => {
		const answer = sourceAnswer(
			{
				kind: "changed",
				sources: [{ source, label: "npm:@acme/polls", outcome: { kind: "removed" } }],
				neededBy: [{ plugin: ids.plugin("ana.mine"), requires: ids.plugin("acme.polls") }],
				rollout: { kind: "none" },
				restartNeeded: false,
			},
			"pi-roam restart",
		);
		assert.deepEqual(answer.lines, ["removed npm:@acme/polls", "ana.mine needs acme.polls, which is gone"]);
	});
});

describe("the sources' lines", () => {
	it("say each source's label, version running and state, its last check or that it's pinned", () => {
		const row = (source: string, fields: Partial<SourceRow>): SourceRow => ({
			source: source as PluginSourceKey,
			label: source,
			listing: { layer: "app", file: null, shadows: [] },
			pinned: false,
			running: null,
			wanted: null,
			repository: "r",
			plugins: [],
			boundary: [],
			state: { kind: "ready" },
			update: null,
			...fields,
		});
		const v = (version: string) => ({ kind: "npm", name: "@acme/polls", version }) as const;
		assert.deepEqual(
			sourceRowLines([
				row("npm:@acme/polls", {
					running: v("1.2.0"),
					update: { checkedAt: ids.epochMs(1), result: { kind: "available", to: v("1.3.0"), blocked: null } },
				}),
				row("git:github.com/acme/tools", { state: { kind: "failed", why: "offline", at: ids.epochMs(1) } }),
				row("npm:@acme/pinned", { running: v("2.0.0"), pinned: true }),
			]),
			[
				"npm:@acme/polls            1.2.0         update available: 1.3.0",
				"git:github.com/acme/tools  —             couldn't install: offline (pi-roam plugin retry git:github.com/acme/tools)",
				"npm:@acme/pinned           2.0.0         pinned",
			],
		);
	});
});
