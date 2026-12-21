// The anchors no subagent is, aborted when the harness opens (their conversation and carrier with them).
// A spawn makes the Durable conversation, its anchor and the anchor's carrier first, then the subagent's row on the
// agent thing; a crash between the two leaves an idle conversation, its anchor and a carrier waiting for a registration
// that never comes. Anchors are a session's subagents: few, read a page at a time.

import type { Context } from "@earendil-works/pi-roam/v1";
import { conversationKey } from "@earendil-works/pi-roam/v1/harness";
import type { Tx } from "@earendil-works/pi-roam/v1/worker";
import type { KnownSettings, OpenHarness } from "@earendil-works/pi-roam/v1/worker/harness";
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
