// The device policy over plugins while the server runs (`src/plugin-policy-view.ts`): the running policy never changes;
// each generation of pi.json is compiled again and says what a restart would change, a new value only when that changes;
// every generation judged is reported once, an overtaken one not at all, and an installed discovery reports the last
// one again.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
// `/v1` first: the base's modules import it, and it re-exports the things layer's (import order).
import "@earendil-works/pi-roam/v1";
import { type ConfigSource, BACKGROUND_CONTEXT as context, type PluginsPolicy } from "@earendil-works/pi-roam/v1";
import type { ConfigReport, ServerConfig } from "../src/config/config-file.ts";
import type { AdminPluginsSection } from "../src/config/pi-config.ts";
import { NO_ADMIN } from "../src/config/places.ts";
import { FollowedValue, type ReadonlyJson } from "../src/followed-value.ts";
import { NO_PLUGIN_POLICY, type PluginPolicy, type PluginsConfigState, pluginPolicyOf } from "../src/plugin-policy.ts";
import { PluginsPolicyView } from "../src/plugin-policy-view.ts";

const ADMIN: ConfigSource = { kind: "file", path: "/etc/pi/pi.json" };

/** pi.json's state at `generation`, the admin layer's plugins section `plugins` (none: no admin file). */
function stateOf(generation: number, plugins?: AdminPluginsSection): PluginsConfigState {
	return {
		name: "pi.json",
		generation,
		layers: {
			admin:
				plugins === undefined
					? { kind: "absent" }
					: { kind: "read", value: { plugins }, sources: [{ source: ADMIN, value: { plugins }, kept: false }] },
			pi: { kind: "absent" },
		},
		problems: [],
	};
}

/** `state` as the followed value takes it. */
const json = (state: PluginsConfigState): ReadonlyJson => state as ReadonlyJson;

/** A reader of pi.json alone: its state followed, and the reports kept, each waking whoever waits for one. */
function reader(first: PluginsConfigState) {
	// The followed value takes JSON: the state is JSON, its admin layer's type open for the keys the policy doesn't read.
	const state = new FollowedValue<ReadonlyJson>(json(first));
	const reports: ConfigReport[] = [];
	let wake = Promise.withResolvers<void>();
	const config = {
		attach: () => state.attach,
		report: (_name: string, report: ConfigReport) => {
			reports.push(report);
			wake.resolve();
			wake = Promise.withResolvers();
			return true;
		},
	} as unknown as ServerConfig;
	/** Waits until a report of `generation` came. */
	const reported = async (generation: number) => {
		while (!reports.some((report) => report.generation === generation)) await wake.promise;
	};
	return { state, reports, config, reported };
}

/** The view over `policy`, its reader at `first`, the plugins found `listed`. */
async function viewOf(policy: PluginPolicy, first: PluginsConfigState, listed: readonly string[] = []) {
	const read = reader(first);
	const view = new PluginsPolicyView({
		policy,
		places: NO_ADMIN,
		home: "/home/ana",
		config: read.config,
		listed: { has: (name) => listed.includes(name) },
	});
	const shown: PluginsPolicy[] = [];
	const attached = await view.attach(
		// The view's own values: `PluginsPolicy`.
		{ advance: (call) => void (call.kind === "value" && shown.push(call.value as PluginsPolicy)), end: () => {} },
		context,
	);
	await view.start(context);
	return { ...read, view, shown, now: () => attached?.value };
}

describe("the pending change", () => {
	it("says the running policy's owner roots, and nothing to change while the file says what runs", async () => {
		const policy = await pluginPolicyOf(stateOf(1, { ownFolder: false }), NO_ADMIN, "/home/ana", context);
		const { reported, now, view } = await viewOf(policy, stateOf(1, { ownFolder: false }));
		await reported(1);
		assert.deepEqual(now(), { ownFolder: { on: false, origin: "/etc/pi/pi.json" }, change: { kind: "same" } });
		view.close();
	});

	it("names the changed fields and their file, and a problem the next start would refuse", async () => {
		const { state, reported, shown, view } = await viewOf(NO_PLUGIN_POLICY, stateOf(1));
		await reported(1);
		state.set(json(stateOf(2, { deny: ["pi.ssh"] })));
		await reported(2);
		state.set(json(stateOf(3, { deny: ["pi.ssh"], required: ["pi.ssh"] })));
		await reported(3);
		assert.deepEqual(
			shown.map(({ change }) => change),
			[
				{ kind: "changed", fields: ["deny"], origins: ["/etc/pi/pi.json"] },
				{ kind: "invalid", problems: ["/etc/pi/pi.json /plugins/deny/0: pi.ssh is both required and denied"] },
			],
		);
		view.close();
	});

	it("gives no new value for a generation that changes nothing it says, and reports that generation", async () => {
		const { state, reported, shown, view } = await viewOf(NO_PLUGIN_POLICY, stateOf(1, { deny: ["pi.ssh"] }));
		await reported(1);
		state.set(json(stateOf(2, { deny: ["pi.ssh"] })));
		await reported(2);
		assert.equal(shown.length, 1, "one change, once");
		view.close();
	});
});

describe("the reports", () => {
	it("reports a generation overtaken during its compile not at all, and the newest once", async () => {
		// The first compile reads a folder (it waits for the file system): two generations come before it ends.
		const first = stateOf(1, { allowSources: [{ folder: "/" }] });
		const { state, reports, reported, view } = await viewOf(NO_PLUGIN_POLICY, first);
		state.set(json(stateOf(2, { deny: ["pi.ssh"] })));
		state.set(json(stateOf(3, { deny: ["pi.ports"] })));
		await reported(3);
		assert.deepEqual(
			reports.map(({ generation }) => generation),
			[3],
			"an overtaken generation reports nothing",
		);
		view.close();
	});

	// Astra, W1 review: a generation delivered before the attachment answered was rolled back to the attachment's value.
	it("keeps a generation delivered while its attachment answers, never going back to the older value", async () => {
		const read = reader(stateOf(1));
		const view = new PluginsPolicyView({
			policy: NO_PLUGIN_POLICY,
			places: NO_ADMIN,
			home: "/home/ana",
			config: read.config,
			listed: { has: () => false },
		});
		const starting = view.start(context);
		read.state.set(json(stateOf(2, { deny: ["pi.ssh"] })));
		await starting;
		await Promise.race([read.reported(1), read.reported(2)]);
		assert.deepEqual(
			read.reports.map(({ generation }) => generation),
			[2],
			"the newer generation kept",
		);
		view.close();
	});

	it("reports the last generation again at an installed discovery", async () => {
		const { reports, reported, view } = await viewOf(NO_PLUGIN_POLICY, stateOf(1, { deny: ["pi.ssh"] }));
		await reported(1);
		view.discovered();
		assert.deepEqual(
			reports.map(({ generation, reporter }) => [generation, reporter]),
			[
				[1, "pi.plugin-policy"],
				[1, "pi.plugin-policy"],
			],
		);
		view.close();
	});
});
