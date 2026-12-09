// Following a watchable for the harness's own state (the pair's references, the interfaces' owners): every new value,
// and the watch's end (a released reference ends its watch rather than sending a value), told to `changed`, until the
// follow is stopped or its context ends; then nothing more is told, also from a watch that attaches only after.

import { BACKGROUND_CONTEXT, type Context, type NativeWatchable, reportError, withCancel } from "@earendil-works/p4/v1";

/** Tells `changed` of each value of `source` and of its watch's end, until the answered stop or `context`'s end. */
export function follow<T>(source: NativeWatchable<T>, changed: (value: T) => void, context: Context): () => void {
	const { context: own, cancel } = withCancel(context);
	const stopped = () => own.abortSignal?.aborted === true;
	source.watch(own).then(
		(handle) => {
			// Stopped while the watch attached: it is ended (or ends now) and tells nothing.
			if (stopped()) return void handle.stop();
			void handle.closed.then(() => {
				if (!stopped()) changed(source.value);
			});
			changed(handle.value);
			try {
				handle.start(async (call) => {
					if (call.kind === "value" && !stopped()) changed(call.value);
				});
			} catch {
				// The watch ended already (the reference released while it attached): `closed` told it.
			}
		},
		(error: unknown) => {
			if (!stopped()) reportError("p4 harness: a follow", error, BACKGROUND_CONTEXT);
		},
	);
	return () => cancel("the follow stopped");
}
