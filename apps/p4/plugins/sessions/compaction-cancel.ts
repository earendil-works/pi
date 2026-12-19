// A running compaction a person cancels (`AgentConversation.cancelCompaction`, the transcript's "Compacting context…
// · Cancel"), by its task as Durable's live state lists it. The lookup in that list is the trust boundary: the harness
// is the whole session's and `abortTask` takes any task id, so only a compaction listed for this conversation may be
// aborted; an id of anything else, or of a compaction that ended, does nothing. Only that compaction stops when no
// generation waits for it: a background one (a threshold's) or one asked by hand, whose waiting `compact` call answers
// as for any aborted one. A blocking one is the run's own: its generation waits for it, and aborted alone it fails the
// run ("Compaction was aborted"), so the conversation is stopped instead, as Stop stops it (the run shows "Stopped"; a
// compaction asked by hand stops with it, a background one goes on, as with any Stop). The Stop waits for the harness's
// parts, so the blocking one is checked again in the commit that counts the Stop: a Cancel whose compaction ended
// meanwhile stops nothing (not the run it blocked, nor a later one). An automatic one cancelled may start again at the
// run's next step, as in pi's coding agent.

import type { Context } from "@earendil-works/p4/v1";
import { type ConversationKey, conversationId } from "@earendil-works/p4/v1/harness";
import { LiveDoc } from "@earendil-works/p4/v1/worker";
import type { OpenHarness } from "@earendil-works/p4/v1/worker/harness";
import { stopRunning } from "./stop.ts";

/** Stops compaction `task` of `conversation` of `open` while it runs (see the file's head); nothing once it ended. */
export async function cancelCompaction(
	open: OpenHarness,
	conversation: ConversationKey,
	task: number,
	context: Context,
): Promise<void> {
	const live = await open.durable.snapshot(LiveDoc, conversationId(conversation), context);
	const listed = live?.compactions?.find(({ taskId }) => taskId === task);
	if (listed === undefined) return;
	if (listed.blocking) {
		await stopRunning(open, conversation, context, { blocking: listed.taskId });
		return;
	}
	await open.durable.abortTask(listed.taskId, context);
}
