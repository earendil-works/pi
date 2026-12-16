// A compaction a person asks for by hand (`AgentConversation.compact`, pi's `/compact [instructions]`): Durable's manual
// compaction, started once the harness is ready (the summary is a request of the conversation's model), and answered
// once it ended, as pi's `/compact` answers: made (its summary placed at once when idle, else at the run's next step),
// refused when it made none (nothing to cut, or a plugin's hook declined it: "Nothing to compact yet"), refused with
// Durable's error as it is when its summary failed (it says so itself: "Summarization failed: …").
// Meanwhile the transcript shows it running from Durable's own list; without this answer a failure would only make
// that marker go, saying nothing. One asked by hand at a time per conversation: of two asked at once (two people, a
// pick twice) the later task (the higher task id) withdraws itself and is refused, whatever order the two read
// Durable's list in: its task was made after the earlier one's, so its read always finds that one, and the earlier
// never finds an earlier one. It is withdrawn at once, not before it starts: `compact()` resumes Durable's scheduler,
// so its first phase may begin meanwhile, and at most the summary request it started then is wasted. An automatic
// compaction doesn't count (Durable lets those overlap, the furthest cut winning).

import { type Context, invalid } from "@earendil-works/p4/v1";
import { type Conversation, LiveDoc } from "@earendil-works/p4/v1/worker";
import type { OpenHarness } from "@earendil-works/p4/v1/worker/harness";
import { messages } from "./messages.ts";

/** Compacts `conversation` of `open` with `instructions`, answering once done; refused when it made no summary. */
export async function compactByHand(
	open: OpenHarness,
	conversation: Conversation,
	context: Context,
	instructions?: string,
): Promise<void> {
	await open.ready(context);
	const task = await conversation.compact(instructions, context);
	const live = await open.durable.snapshot(LiveDoc, conversation.id, context);
	if (live?.compactions?.some(({ trigger, taskId }) => trigger === "manual" && taskId < task) === true) {
		await open.durable.abortTask(task, context);
		throw invalid("args", "sessions: a compaction is already running", {
			message: messages.message("compactionRunning"),
		});
	}
	const { outcome } = (await open.durable.waitForTask(task, context)).state;
	switch (outcome.status) {
		case "completed":
			// A summary placed has its entry (idle) or its placing submission (busy); neither: nothing was cut, or a hook
			// declined it.
			if (outcome.result.entryId === undefined && outcome.result.submissionId === undefined)
				throw invalid("args", "sessions: nothing to compact yet", {
					message: messages.message("nothingToCompact"),
				});
			return;
		// Stopped meanwhile (a Stop aborts a manual compaction): nothing to say.
		case "aborted":
			return;
		case "failed":
		case "faulted":
			throw failed(outcome.error.message);
		case "orphaned":
			throw failed(outcome.reason);
	}
}

/** The refusal of a compaction that failed with `error`: Durable's words as they are, logged with what failed. */
function failed(error: string) {
	return invalid("args", `sessions: the compaction failed: ${error}`, {
		message: messages.message("compactionFailed", error),
	});
}
