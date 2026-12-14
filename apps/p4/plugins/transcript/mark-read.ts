// Marking a session read from what a view shows (target §20's frame): the reader's `ReadAt` set to the
// newest answer shown. The mark only rises: a lower value (another device read further) is refused with the message
// key `markBelow`, which is done, not a failure.

import { type Context, type EpochMs, isChordError, type MyMarks, type SessionId } from "@earendil-works/p4/v1";
import { ReadAt } from "@earendil-works/p4/v1/sessions";
import { type Held, messageOf } from "@earendil-works/p4/v1/web";

/**
 * Sets the reader's read mark on `session` to `answeredAt` through `marks` (the reader's `MyMarks`, held; its `set` is
 * given by no tick); a refusal for being lower is done.
 */
export async function markRead(
	marks: Held<typeof MyMarks>,
	session: SessionId,
	answeredAt: EpochMs,
	context: Context,
): Promise<void> {
	try {
		await marks.plain.set({ workspace: session, row: session, mark: ReadAt.name, value: answeredAt }, context);
	} catch (failure: unknown) {
		if (!(isChordError(failure, "invalid") && messageOf(failure)?.key === "markBelow")) throw failure;
	}
}
