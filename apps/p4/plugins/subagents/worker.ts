// The subagents plugin on a session's worker (target §9, "Subagents").
// The `subagent` tool comes from the nearest subagent tools thing the agents hold, while it gives them Use and is
// switched on; a call is checked again when it runs (`tool-gate.ts`).
// The anchor and carrier tasks are in every conversation, given the tool or not: pending carriers resume after a
// restart and queued messages are delivered whatever happens to the subagent tools thing. An archived subagent's work
// stops as a person's Stop does (counted, its conversation aborted), then what stays queued is withdrawn too, kept
// inputs included: nobody places a put-away conversation's queue. Anchors no registry row
// names (a spawn cut off between its Durable conversation and A's row) are ended when the harness opens.

import { type Context, contribute, defineFacet, until, withTicks } from "@earendil-works/p4/v1";
import { conversationId } from "@earendil-works/p4/v1/harness";
import { defineExtension, LiveDoc } from "@earendil-works/p4/v1/worker";
import {
	againWhen,
	HarnessPlugins,
	type OpenHarness,
	SessionHarness,
	type SessionObjects,
	SessionSettings,
	type SessionSettings as Settings,
	thingHarness,
} from "@earendil-works/p4/v1/worker/harness";
import { emptyQueue, stopConversation } from "@earendil-works/p4/v1/worker/sessions";
import { agentTools } from "./agent-tools.ts";
import { type SubagentToolsId, SubagentToolsKind } from "./contract.ts";
import { endOrphans } from "./orphans.ts";
import { subagentsPlugin } from "./plugin.ts";
import { Anchor, carrier } from "./tasks.ts";
import { subagentTool } from "./tool.ts";
import { gatedTool } from "./tool-gate.ts";

export default defineFacet((host, self) => {
	agentTools(self);
	contribute(host, subagentsPlugin.id("subagents"), (self) => {
		const settings = self.registry(SessionSettings);
		const harness = self.registry(SessionHarness);
		/** The session's objects as the parts were given them last (each give a new value: what a one-shot's archive waits for). */
		const given = self.writable<SessionObjects | undefined>(undefined);
		const sources = { settings, harness, given };
		const Carrier = carrier(sources);
		self.contribute(HarnessPlugins, [
			defineExtension({ name: subagentsPlugin.id("tasks"), tasks: [Anchor, Carrier] }),
		]);
		// The thing the part was last given as the nearest: a nearer one made since (or none held any more) calls the part
		// again, and a tool built from the one before refuses its call from then on, also while that thing's reference
		// still lives (held further up).
		let nearestNow: SubagentToolsId | undefined;
		const inEffect = (thing: SubagentToolsId) => thing === nearestNow;
		thingHarness(self, SubagentToolsKind, (things, objects) => {
			// Each give records its objects, given or not the tool.
			const effect = async () => given.set(objects);
			// The nearest one held (`override`) gives the tool while it grants Use and is switched on; a flip of its switch
			// gives the part again (`again`), so the next request has the tool or lacks it.
			const nearest = things.at(-1);
			nearestNow = nearest?.thing;
			const use = nearest === undefined ? undefined : withTicks(nearest.ref, "use");
			if (nearest === undefined || use === undefined) return { effect };
			const again = againWhen([use.enabled], (on) => on);
			if (!use.enabled.value) return { effect, again };
			return { tools: [gatedTool(subagentTool(objects, sources, Carrier), nearest, inEffect)], effect, again };
		});
		/** The archived subagents whose work was stopped on this worker (a restore lets one run again). */
		const stopped = new Set<string>();
		const follow = async (open: OpenHarness | undefined, now: Settings | undefined | null, context: Context) => {
			if (open === undefined || open.closing || now === undefined || now === null || !now.known) return;
			for (const [key, own] of now.conversations) {
				if (own.archived !== true) stopped.delete(key);
				else if (!stopped.has(key)) {
					stopped.add(key);
					// Only a run under way is work to stop (an abort commits even with nothing to stop). What stays queued
					// (another agent's message, which a Stop keeps) goes too: nobody places a put-away conversation's queue, and
					// a carrier waiting on one settles.
					if ((await open.durable.snapshot(LiveDoc, conversationId(key), context))?.run !== undefined)
						await stopConversation(open, key, context);
					await emptyQueue(open, key, context);
				}
			}
		};
		self.on(settings, ({ value }, ctx) => follow(harness.value, value, ctx));
		self.on(harness, async ({ value }, ctx) => {
			if (value === undefined) return;
			stopped.clear();
			await follow(value, settings.value, ctx);
			const known = await until(settings, (now) => now !== undefined, ctx);
			if (known?.known === true) await endOrphans(value, known, ctx);
		});
	});
});
