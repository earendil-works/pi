// The subagents plugin on a session's worker (target §9, "Subagents"): the `subagent` tool for the agents holding the
// subagent tools (Use; `tool.ts`), the anchor and reporter tasks in every conversation, given or not (an extension of
// their own: pending reporters resume after a restart and queued messages are delivered whatever happens to the
// subagent tools thing), the archive follower (an archived subagent's work stops: its conversation aborted, its queued
// messages kept), and the sweep of anchors no registry row names (a spawn cut off between its Durable conversation and
// A's row): ended when the harness opens.

import { type Context, contribute, conversationId, defineFacet, until, withTicks } from "@earendil-works/p4/v1";
import {
	defineExtension,
	HarnessPlugins,
	LiveDoc,
	type OpenHarness,
	SessionHarness,
	type SessionObjects,
	SessionSettings,
	type SessionSettings as Settings,
	thingHarness,
} from "@earendil-works/p4/v1/worker";
import { SubagentToolsKind } from "./contract.ts";
import { endOrphans } from "./orphans.ts";
import { subagentsPlugin } from "./plugin.ts";
import { Anchor, reporter } from "./tasks.ts";
import { subagentTool } from "./tool.ts";

export default defineFacet((host) => {
	contribute(host, subagentsPlugin.id("subagents"), (self) => {
		const settings = self.registry(SessionSettings);
		const harness = self.registry(SessionHarness);
		/** The session's objects as the parts were given them last (each give a new value: what a one-shot's archive waits for). */
		const given = self.writable<SessionObjects | undefined>(undefined);
		const sources = { settings, harness, given };
		const Reporter = reporter(sources);
		self.contribute(HarnessPlugins, [
			defineExtension({ name: subagentsPlugin.id("tasks"), tasks: [Anchor, Reporter] }),
		]);
		thingHarness(self, SubagentToolsKind, (things, objects) => {
			// Each give records its objects, given or not the tool.
			const effect = async () => given.set(objects);
			// The nearest one held (`override`) gives the tool while it grants Use.
			const nearest = things.at(-1);
			if (nearest === undefined || withTicks(nearest.ref, "use") === undefined) return { effect };
			return { tools: [subagentTool(objects, sources, Reporter)], effect };
		});
		/** The archived subagents whose work was stopped on this worker (a restore lets one run again). */
		const stopped = new Set<string>();
		const follow = async (open: OpenHarness | undefined, now: Settings | undefined | null, context: Context) => {
			if (open === undefined || open.closing || now === undefined || now === null || !now.known) return;
			for (const [key, own] of now.conversations) {
				if (own.archived !== true) stopped.delete(key);
				else if (!stopped.has(key)) {
					stopped.add(key);
					// Only a run under way is work to stop (an abort commits even with nothing to stop).
					const id = conversationId(key);
					if ((await open.durable.snapshot(LiveDoc, id, context))?.run !== undefined)
						await (await open.durable.conversation(id, context))?.abort(context);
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
