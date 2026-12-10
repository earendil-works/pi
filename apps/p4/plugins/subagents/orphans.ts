// The anchors no subagent is: a spawn makes the Durable conversation, its anchor and the anchor's carrier first, then
// the subagent's row on the agent thing; cut off between the two (a crash), it leaves an idle conversation, its anchor
// (`completing` while the conversation lives, or not run yet) and a carrier waiting for a registration that never comes.
// When the harness opens, each such anchor is aborted (its conversation and its carrier with it). Anchors are a
// session's subagents: few, read a page at a time.

import type { Context } from "@earendil-works/p4/v1";
import { conversationKey } from "@earendil-works/p4/v1/harness";
import type { Tx } from "@earendil-works/p4/v1/worker";
import type { KnownSettings, OpenHarness } from "@earendil-works/p4/v1/worker/harness";
import { Anchor } from "./tasks.ts";

/** How many anchors one read takes. */
const PAGE = 50;

/** Aborts every live anchor of `open`'s Durable whose conversation `settings` name no subagent of. */
export async function endOrphans(open: OpenHarness, settings: KnownSettings, context: Context): Promise<void> {
	for (const status of LIVE) await endOrphansIn(open, settings, status, context);
}

/** The states of a live anchor: not run yet (a spawn cut off before its first scheduling), or holding its conversation. */
const LIVE = ["running", "completing"] as const;

/** Aborts each anchor in `status` whose conversation `settings` name no subagent of. */
async function endOrphansIn(
	{ durable }: OpenHarness,
	settings: KnownSettings,
	status: (typeof LIVE)[number],
	context: Context,
): Promise<void> {
	let cursor: Parameters<Tx["scanTasks"]>[2];
	for (;;) {
		const page = await durable.commit(async (tx) => {
			const anchors = await tx.scanTasks({ kind: Anchor.definition.name, status }, PAGE, cursor);
			const orphans = [];
			for (const anchor of anchors.items) {
				const owned = (await tx.scanConversations({ ownerTaskId: anchor.id }, 1)).items[0];
				if (owned === undefined || settings.conversations.get(conversationKey(owned.id))?.name === undefined)
					orphans.push(anchor.id);
			}
			return { orphans, next: anchors.next };
		}, context);
		for (const anchor of page.orphans) await durable.abortTask(anchor, context);
		if (page.next === undefined) return;
		cursor = page.next;
	}
}
