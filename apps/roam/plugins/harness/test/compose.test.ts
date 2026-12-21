// How the harness's worker registries compose (`compose.ts`): the always-installed extensions by name, the first by
// plugin name keeping a name; Durable's run settings with one owner per top-level field, an object field not merged
// across plugins; a session input one plugin gives, `null` when none does.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { defineExtension, type Extension } from "@earendil-works/pi-roam/v1/worker";
import { onlyContribution, pluginsByName, runSettings } from "../compose.ts";
import type { RunSettings } from "../contract.worker.ts";

/** A table entry of `plugin` holding `value`. */
const entry = <C>(plugin: string, value: C) => ({ plugin, version: 1, value });

/** A compose context collecting its reports. */
const reporting = () => {
	const reports: { message: string; plugins: readonly string[] }[] = [];
	return { reports, context: { report: (conflict: (typeof reports)[number]) => void reports.push(conflict) } };
};

describe("HarnessPlugins", () => {
	it("keys extensions by name in table order; a name contributed twice keeps the first, reported", () => {
		const { reports, context } = reporting();
		const a = defineExtension({ name: "a" });
		const value = pluginsByName(
			[
				entry<readonly Extension[]>("p1", [a, defineExtension({ name: "b" })]),
				entry<readonly Extension[]>("p2", [defineExtension({ name: "a" }), defineExtension({ name: "c" })]),
			],
			context,
		);
		assert.deepEqual([...value.keys()], ["a", "b", "c"]);
		assert.equal(value.get("a")?.value, a);
		assert.equal(value.get("c")?.plugin, "p2");
		assert.deepEqual(
			reports.map(({ plugins }) => plugins),
			[["p1", "p2"]],
		);
	});
});

describe("HarnessSettings", () => {
	it("takes each field from the first plugin that sets it, reports a second, keeps its other fields", () => {
		const { reports, context } = reporting();
		const value = runSettings(
			[
				entry<RunSettings>("compaction", { compaction: { reserveTokens: 1 }, restartLimit: 3 }),
				entry<RunSettings>("policies", { compaction: { keepRecentTokens: 2 }, retry: { maxRetries: 1 } }),
			],
			context,
		);
		assert.deepEqual(value, {
			steeringMode: "all",
			followUpMode: "all",
			compaction: { reserveTokens: 1 },
			restartLimit: 3,
			retry: { maxRetries: 1 },
		});
		assert.deepEqual(reports, [
			{ message: 'the run setting "compaction" is set twice', plugins: ["compaction", "policies"] },
		]);
	});

	it("gives Pi Roam's queue modes and Durable's other defaults without a contribution; a plugin's own wins", () => {
		assert.deepEqual(runSettings([], reporting().context), { steeringMode: "all", followUpMode: "all" });
		const own = runSettings([entry<RunSettings>("queues", { steeringMode: "one-at-a-time" })], reporting().context);
		assert.deepEqual(own, { steeringMode: "one-at-a-time", followUpMode: "all" });
	});
});

describe("a session input", () => {
	it("is null without a contribution, the one contribution's value, and the first with a second reported", () => {
		const { reports, context } = reporting();
		assert.equal(onlyContribution([], context), null);
		assert.equal(onlyContribution([entry("sessions", 1)], context), 1);
		assert.equal(onlyContribution([entry("a", 1), entry("b", 2)], context), 1);
		assert.deepEqual(
			reports.map(({ plugins }) => plugins),
			[["a", "b"]],
		);
	});
});
