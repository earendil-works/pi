// The waits under way in the running case, each named by the line that waited: no wait of a test has a deadline of its
// own (a deadline races the machine's speed; the case's timeout is the hang guard), so a case that times out names the
// waits it was stuck in (`pending-setup.ts` prints them).

/** The waits under way, by key: what each waits for and where it was made. */
const waits = new Map<symbol, string>();

/** Marks a wait under way, named `what` and by the line that called the wait helper; the function returned ends it. */
export function pendingWait(what: string): () => void {
	const key = Symbol(what);
	// Frames: this function, the wait helper, its caller.
	const at = new Error().stack?.split("\n")[3]?.trim() ?? "at an unknown place";
	waits.set(key, `${what} (${at})`);
	return () => void waits.delete(key);
}

/** The waits under way, forgotten: a case starts with none, and a failed one prints them. */
export function takePendingWaits(): string[] {
	const named = [...waits.values()];
	waits.clear();
	return named;
}
