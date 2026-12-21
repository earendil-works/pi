// Following a watchable for the harness's own state (the pair's references, the interfaces' owners).
// The watch's end is told too: a released reference ends its watch rather than sending a value. Once the follow is
// stopped or its context ends nothing more is told, also from a watch that attaches only after.

import {
	BACKGROUND_CONTEXT,
	type Context,
	type NativeWatchable,
	reportError,
	withCancel,
} from "@earendil-works/pi-roam/v1";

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
			if (!stopped()) reportError("pi-roam harness: a follow", error, BACKGROUND_CONTEXT);
		},
	);
	return () => cancel("the follow stopped");
}
