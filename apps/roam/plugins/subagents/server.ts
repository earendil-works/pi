// The subagents plugin on the server: the subagent tools kind registered with the things layer (`thingServer`, target
// §4) over its store. Each thing's switches are one document keyed by the thing's id: `enabled` (on until first
// written) and the switches off besides it, `disabled` (`manage`, none until written); never listed, sorted or
// searched, so a document, not a table (a thing value can't check a lock in its write's commit). Pi's `enabled` takes
// its value from the files (`policy.value`, target §4 "Device policy"), and a lock there withholds Edit; every write of
// `enabled` passes the lock check in its commit. A flip of `manage` switches it alone in its commit.

import { bool, defineFacet, keyed, method, obj, oneOf, opt, type Static } from "@earendil-works/pi-roam/v1";
import { MANAGE } from "@earendil-works/pi-roam/v1/harness";
import { type Applied, checkLocks, policySnapshot, thingServer } from "@earendil-works/pi-roam/v1/server";
import { SubagentToolsDisabled, SubagentToolsId, SubagentToolsKind } from "./contract.ts";
import { subagentsPlugin } from "./plugin.ts";

/** A subagent tools thing's switches as stored: the tool's, and the switches off besides it. */
const Switch = obj({ enabled: bool(), disabled: SubagentToolsDisabled });

/** The switches of a thing never written: all on. */
const ON: Static<typeof Switch> = { enabled: true, disabled: [] };

/** Each subagent tools thing's switches, by thing. */
const Switches = subagentsPlugin.document("switches", {
	schema: Switch,
	// 2: `disabled`. Version 1's documents (`{ enabled }`, checked when written) had every other switch on.
	version: 2,
	migrate: (old) => ({ enabled: (old as { readonly enabled: boolean }).enabled, disabled: [] }),
	keyed: true,
	persist: true,
	initial: () => ON,
	// Two small fields: each write stores the whole value as a new base, so only the latest is kept and a load replays
	// nothing.
	checkpointWhen: () => true,
});

/** The subagent tools things' switches and their writes. Server code of this plugin only: it checks no caller. */
export const SubagentToolsStore = subagentsPlugin.local("switches-store", {
	// 2: the switches' `disabled`, `set`'s fields each optional, `switchTool`.
	version: 2,
	params: {},
	members: {
		/** Thing `key`'s switches: `get` answers `undefined` until first written, `at` all on. */
		switches: keyed(Switch),
		/**
		 * Writes the fields given of thing `subagentTools`' switches in one commit, refused there by a lock on `enabled`.
		 * A write still under way when the thing is deleted can land after `clear` and leave its value behind; nothing
		 * reads it then.
		 */
		set: method(obj({ subagentTools: SubagentToolsId, enabled: opt(bool()), disabled: opt(SubagentToolsDisabled) })),
		/** Switches `tool` of thing `subagentTools` on or off alone in its commit; answers the switches off now. */
		switchTool: method(
			obj({ subagentTools: SubagentToolsId, tool: oneOf(MANAGE), on: bool() }),
			SubagentToolsDisabled,
		),
		/** Removes thing `subagentTools`' switches. Safe to repeat. */
		clear: method(obj({ subagentTools: SubagentToolsId })),
	},
});

/** That `apply` wrote a field. */
const WRITTEN: Applied = { kind: "written" };

export default defineFacet((host) => {
	host.serve(SubagentToolsStore, (_params, self) => {
		const switches = self.document(Switches);
		const policy = policySnapshot(self);
		return {
			switches,
			set: ({ subagentTools, enabled, disabled }, ctx) =>
				self.tx(async (tx) => {
					const draft = await tx.draft(switches, subagentTools);
					if (enabled !== undefined) {
						const change = { field: "enabled", from: draft.enabled, to: enabled };
						tx.check(() => checkLocks(policy, SubagentToolsKind.name, subagentTools, [change], ctx));
						draft.enabled = enabled;
					}
					// Each switch once (`manage` the only one): a list given twice over reads as it once.
					if (disabled !== undefined) draft.disabled = disabled.includes(MANAGE) ? [MANAGE] : [];
					return null;
				}, ctx),
			switchTool: ({ subagentTools, tool, on }, ctx) =>
				self.tx(async (tx) => {
					const draft = await tx.draft(switches, subagentTools);
					// `manage` is the only switch besides `enabled`: off, it is the one off.
					draft.disabled = on ? draft.disabled.filter((name) => name !== tool) : [tool];
					return [...draft.disabled];
				}, ctx),
			clear: async ({ subagentTools }, ctx) => {
				await switches.retire(subagentTools, ctx);
				return null;
			},
		};
	});
	// Version 1 is served through the agent tools interface's mappings (its members need none): a holder of it, only code
	// from before the switch, reads Use alone as the tool's permission until it reloads, which every apply makes it do.
	thingServer(host, SubagentToolsKind, {
		implement: ({ thing: subagentTools, self }) => {
			const store = self.get(SubagentToolsStore, {});
			// Pinned for this object: loaded before it goes live, kept while it lives.
			const value = store.switches.at(subagentTools);
			return {
				enabled: () => self.derive([value], ([stored]) => stored.enabled),
				disabled: () => self.derive([value], ([stored]) => stored.disabled),
				set: ({ enabled }, ctx) => store.set({ subagentTools, enabled }, ctx),
				switchTool: ({ tool, on }, ctx) => store.switchTool({ subagentTools, tool, on }, ctx),
			};
		},
		making: async ({ thing: subagentTools, input: { enabled, disabled } }, ctx) => {
			if (enabled === undefined && disabled === undefined) return;
			await (await ctx.get(SubagentToolsStore, {})).set({ subagentTools, enabled, disabled }, ctx);
		},
		deleted: async (subagentTools, ctx) => {
			await (await ctx.get(SubagentToolsStore, {})).clear({ subagentTools }, ctx);
		},
		policy: {
			value: {
				// The file's form is the stored one (a boolean): nothing to convert.
				fields: { enabled: bool() },
				read: async (subagentTools, ctx) => ({
					enabled: ((await (await ctx.get(SubagentToolsStore, {})).switches.get(subagentTools, ctx)) ?? ON)
						.enabled,
				}),
				apply: async (subagentTools, { enabled }, ctx) => {
					if (enabled === undefined) return {};
					await (await ctx.get(SubagentToolsStore, {})).set({ subagentTools, enabled }, ctx);
					return { enabled: WRITTEN };
				},
			},
			lock: { withholds: ["edit"] },
		},
	});
});
