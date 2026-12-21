// Marking a session read from what a view shows (target §20): the reader's `ReadAt` set to the newest answer shown.
// The mark only rises: a lower value (another device read further) is refused with `markBelow`, which is done, not a
// failure. A write the page's link took down with it (`unavailable`: a phone put away mid-write) is no failure either:
// the connection's return writes the mark again, so the view never shows a notice that nothing would clear.

import { type Context, type EpochMs, isChordError, MyMarks, type SessionId } from "@earendil-works/pi-roam/v1";
import { ReadAt } from "@earendil-works/pi-roam/v1/sessions";
import {
	messageOf,
	PageConnection,
	type PlainAccess,
	useAction,
	useHeld,
	useRegistry,
} from "@earendil-works/pi-roam/v1/web";
import { useCallback, useEffect, useMemo, useState } from "react";

/** The marks' hold reads nothing: their `set` is all a mark calls. */
const NO_READ = [] as const;

/**
 * The reader's read mark on `session` from what the transcript shows: the newest answer reported (`onShown`) is
 * written (`markRead`) once the reader's `MyMarks` is held (a report before then is kept, not lost, while it loads),
 * and again each time the page's connection comes back; the view's `error` is the marks' hold's own failure, in its
 * words, else a write's refusal other than for being lower or a lost link. One object while both stay.
 */
export function useMarkRead(session: SessionId): {
	readonly onShown: (answeredAt: EpochMs) => void;
	readonly error: string | undefined;
} {
	const hold = useHeld(MyMarks, {}, NO_READ);
	const marks = hold.kind === "ready" ? hold.held : undefined;
	const { overlap, error: refused } = useAction(marks);
	// The marks can't be held: no write will go, so the view says why rather than waiting for good.
	const error = hold.kind === "failed" ? hold.error : refused;
	// The newest answer reported, with the session it was reported for (the view may show another one since).
	const [shown, setShown] = useState<{ readonly session: SessionId; readonly answeredAt: EpochMs }>();
	const onShown = useCallback(
		(answeredAt: EpochMs) =>
			setShown((before) =>
				before?.session === session && before.answeredAt >= answeredAt ? before : { session, answeredAt },
			),
		[session],
	);
	// Offline, a write would only fail; the connection's return runs the effect again, so a write the link took down
	// is made then.
	const connection = useRegistry(PageConnection);
	const connected = connection === undefined || connection === "connected";
	// A new report, the marks' arrival or the connection's return writes; a write again of the same value changes
	// nothing (the mark only rises).
	useEffect(() => {
		if (!connected || marks === undefined || shown?.session !== session) return;
		void overlap((ctx) => markRead(marks.plain, session, shown.answeredAt, ctx));
	}, [connected, marks, shown, session, overlap]);
	return useMemo(() => ({ onShown, error }), [onShown, error]);
}

/**
 * Sets the reader's read mark on `session` to `answeredAt` through `marks` (the `set` of the reader's held `MyMarks`,
 * `held.plain`: given by no tick); a refusal for being lower is done, and so is a write its link took down
 * (`unavailable`), which `useMarkRead` makes again once the connection is back.
 */
export async function markRead(
	marks: Pick<PlainAccess<typeof MyMarks>, "set">,
	session: SessionId,
	answeredAt: EpochMs,
	context: Context,
): Promise<void> {
	try {
		await marks.set({ workspace: session, row: session, mark: ReadAt.name, value: answeredAt }, context);
	} catch (failure: unknown) {
		if (isChordError(failure, "unavailable")) return;
		if (!(isChordError(failure, "invalid") && messageOf(failure)?.key === "markBelow")) throw failure;
	}
}
