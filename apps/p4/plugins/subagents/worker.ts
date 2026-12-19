// The subagents plugin on a session's worker (target §9, "Subagents").
// The subagent tools (`tool.ts`, behind code mode) come from the nearest subagent tools thing the agents hold, while it
// gives them Use and is switched on; a call is checked again when it runs (`tool-gate.ts`). While its `manage` is off,
// the kind's own tools (`agent-tools.ts`) are withheld too.
// The anchor and carrier tasks are in every conversation, given the tools or not: pending carriers resume after a
// restart and queued messages are delivered whatever happens to the subagent tools thing. An archived subagent's run
// under way stops as a person's Stop does (counted, its conversation aborted), once the harness's parts are ready and
// only while it is still archived then (a restore during that wait keeps its new run; a later archive stops it again);
// nothing once the session's work ended meanwhile. Then what stays queued is withdrawn too, kept inputs included:
// nobody places a put-away conversation's queue. A row with no conversation is skipped. Anchors no registry row names
// (a spawn cut off between its Durable conversation and A's row) are ended when the harness opens.

import { type Context, contribute, defineFacet, until, withTicks } from "@earendil-works/p4/v1";
import { type ConversationKey, conversationId, MANAGE } from "@earendil-works/p4/v1/harness";
import { defineExtension, LiveDoc } from "@earendil-works/p4/v1/worker";
import {
	againAll,
	againWhen,
	HarnessPlugins,
	managedPart,
	type OpenHarness,
	SessionHarness,
	type SessionObjects,
	SessionSettings,
	type SessionSettings as Settings,
	thingHarness,
} from "@earendil-works/p4/v1/worker/harness";
import { emptyQueue, stopRunning } from "@earendil-works/p4/v1/worker/sessions";
import { agentTools } from "./agent-tools.ts";
import { type SubagentToolsId, SubagentToolsKind } from "./contract.ts";
import { endOrphans } from "./orphans.ts";
import { subagentsPlugin } from "./plugin.ts";
import { Anchor, carrier } from "./tasks.ts";
import { subagentTools } from "./tool.ts";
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
			// Each give records its objects, given or not the tools.
			const effect = async () => given.set(objects);
			// The nearest one held (`override`) gives the subagent tools while it grants Use and is switched on, and the
			// kind's own tools while its `manage` is on; a flip of either gives the part again (`again`), so the next request
			// has the tools or lacks them.
			const nearest = things.at(-1);
			nearestNow = nearest?.thing;
			const use = nearest === undefined ? undefined : withTicks(nearest.ref, "use");
			if (nearest === undefined || use === undefined) return { effect };
			const managed = managedPart(use.disabled.value);
			const again = againAll(
				againWhen([use.enabled], (on) => on),
				againWhen([use.disabled], (off) => off.includes(MANAGE)),
			);
			if (!use.enabled.value) return { effect, ...managed, again };
			return {
				tools: subagentTools(objects, sources, Carrier).map((tool) => gatedTool(tool, nearest, inEffect)),
				effect,
				...managed,
				again,
			};
		});
		/** Whether conversation `key` is archived in the settings now (read again after a wait). */
		const archived = (key: ConversationKey): boolean => {
			const now = settings.value;
			return now?.known === true && now.conversations.get(key)?.archived === true;
		};
		/** The archived subagents whose work was stopped on this worker (a restore lets one run again). */
		const stopped = new Set<ConversationKey>();
		// Synchronous, so it sees every restore: the follower below may wait for the parts through a restore and the next
		// archive of the same subagent, and changes made meanwhile reach it folded into the newest value.
		self.on(settings, ({ value }) => {
			if (value?.known !== true) return;
			for (const key of stopped) if (value.conversations.get(key)?.archived !== true) stopped.delete(key);
		});
		const follow = async (open: OpenHarness | undefined, now: Settings | undefined | null, context: Context) => {
			if (open === undefined || open.closing || now === undefined || now === null || !now.known) return;
			try {
				for (const [key, own] of now.conversations) {
					// `now` may be older than a wait before this row: archived now too, or left to a later call.
					if (own.archived !== true || stopped.has(key) || !archived(key)) continue;
					stopped.add(key);
					// No conversation (a spawn cut off before it): nothing to stop. Only a run under way is work to stop:
					// an idle one costs no wait for the parts. The Stop waits for the parts, so whether the conversation
					// is still archived is read again where it is counted (a restore meanwhile keeps its new run).
					const live = await open.durable.snapshot(LiveDoc, conversationId(key), context);
					if (live === undefined) continue;
					if (live.run !== undefined) await stopRunning(open, key, context, { still: () => archived(key) });
					// What stays queued (another agent's message, which a Stop keeps) goes too: nobody places a put-away
					// conversation's queue, and a carrier waiting on one settles.
					if (!open.closing && archived(key)) await emptyQueue(open, key, context);
				}
			} catch (error) {
				// The session's work ended while a Stop waited or ran (refused, or Durable closed under it): its work is over.
				if (open.closing) return;
				throw error;
			}
		};
		self.on(settings, ({ value }, ctx) => follow(harness.value, value, ctx));
		self.on(harness, async ({ value }, ctx) => {
			if (value === undefined) return;
			stopped.clear();
			await follow(value, settings.value, ctx);
			const known = await until(settings, (now) => now !== undefined, ctx);
			if (known?.known === true && !value.closing) await endOrphans(value, known, ctx);
		});
	});
});
