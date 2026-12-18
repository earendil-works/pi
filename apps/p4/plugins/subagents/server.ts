// The subagents plugin on the server: the subagent tools kind registered with the things layer (`thingServer`, target
// §4) over its store. Each thing's switch is one document keyed by the thing's id, on until first written; never
// listed, sorted or searched, so a document, not a table (a thing value can't check a lock in its write's commit).
// Pi's switch takes its value from the files (`policy.value`, target §4 "Device policy"), and a lock there withholds
// Edit; every write of `enabled` passes the lock check in its commit.

import { bool, defineFacet, keyed, method, obj } from "@earendil-works/p4/v1";
import { type Applied, checkLocks, policySnapshot, thingServer } from "@earendil-works/p4/v1/server";
import { SubagentToolsId, SubagentToolsKind } from "./contract.ts";
import { subagentsPlugin } from "./plugin.ts";

/** A subagent tools thing's switch as stored. */
const Switch = obj({ enabled: bool() });

/** The switch of a thing never written: on. */
const ON = { enabled: true };

/** Each subagent tools thing's switch, by thing. */
const Switches = subagentsPlugin.document("switches", {
	schema: Switch,
	version: 1,
	keyed: true,
	persist: true,
	initial: () => ON,
	// One boolean: each write stores the whole value as a new base, so only the latest is kept and a load replays nothing.
	checkpointWhen: () => true,
});

/** The subagent tools things' switches and their writes. Server code of this plugin only: it checks no caller. */
export const SubagentToolsStore = subagentsPlugin.local("switches-store", {
	version: 1,
	params: {},
	members: {
		/** Thing `key`'s switch: `get` answers `undefined` until first written, `at` on. */
		switches: keyed(Switch),
		/**
		 * Switches thing `subagentTools` on or off, refused at the commit by a lock. A write still under way when the
		 * thing is deleted can land after `clear` and leave its value behind; nothing reads it then.
		 */
		set: method(obj({ subagentTools: SubagentToolsId, enabled: bool() })),
		/** Removes thing `subagentTools`' switch. Safe to repeat. */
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
			set: ({ subagentTools, enabled }, ctx) =>
				self.tx(async (tx) => {
					const draft = await tx.draft(switches, subagentTools);
					const change = { field: "enabled", from: draft.enabled, to: enabled };
					tx.check(() => checkLocks(policy, SubagentToolsKind.name, subagentTools, [change]));
					draft.enabled = enabled;
					return null;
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
				set: ({ enabled }, ctx) => store.set({ subagentTools, enabled }, ctx),
			};
		},
		making: async ({ thing: subagentTools, input }, ctx) => {
			if (input.enabled === undefined) return;
			await (await ctx.get(SubagentToolsStore, {})).set({ subagentTools, enabled: input.enabled }, ctx);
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
