// External stores over Chord's watchables (slice 11 §3): what React's `useSyncExternalStore` reads. A store's snapshot
// is the watchable's current value (`undefined` while it has none: a reference not bound yet, or a member its binding
// lacks (not granted), a registry that lost its value; an ended reference's member gives its last value; nothing
// throws during a render); subscribing follows it, every change notifying React, until the unsubscribe. A writable or
// a registry value is followed without a watch, keeping no value (the snapshot reads the source): a registry value a
// reload retired is kept by no store, and a store subscribed while the registry has no value sees its recovery.

import { BACKGROUND_CONTEXT, withAbortSignal, withContextValue } from "../context/index.ts";
import { FIRST_FAILURE, FollowedSource } from "../state/internal.ts";
import type { NativeWatchable, Watchable } from "../watch.ts";

/** What `useSyncExternalStore` takes: subscribe (returning its unsubscribe) and the current snapshot. */
export type ExternalStore<T> = {
	/** `onFirstFailure`: re-read a JSON source once if it fails before its first value, even if already failed. */
	readonly subscribe: (changed: () => void, onFirstFailure?: () => void) => () => void;
	readonly snapshot: () => T | undefined;
};

/** The store of `source` (a state member, a derive, a registry value, `ref.state`); none for `undefined`. */
export function watchStore<T>(source: Watchable<T> | NativeWatchable<T> | undefined): ExternalStore<T> {
	return {
		subscribe: (changed, onFirstFailure) => {
			if (source === undefined) return () => {};
			// Feature detection: `NativeWatchable` is a public interface an app may implement itself; Chord's writables and
			// registry values can be followed without a watch, keeping no value. React checks the snapshot again once
			// subscribed, so a change between its render and this subscription is not missed.
			if (source instanceof FollowedSource) return source.notifyChanges(changed, BACKGROUND_CONTEXT);
			const abort = new AbortController();
			let context = withAbortSignal(abort.signal, BACKGROUND_CONTEXT);
			if (onFirstFailure !== undefined) context = withContextValue(FIRST_FAILURE, onFirstFailure, context);
			// A watch that rejects means no more changes: its source ended or the abort came first (a JSON source's watch
			// waits through a failure before its first value, ERNDL-1797), or another native source failed with no last
			// value (its watch rejects then, design §11): its recovery reaches the snapshot at the next render that reads it.
			source.watch(context).then(
				(watch) => {
					// The component unsubscribed while the watch was made: the abort stopped it, nothing to follow.
					if (abort.signal.aborted) return;
					(watch.start as (listener: () => Promise<void>) => void)(async () => {
						changed();
					});
					// A watch starts at the value it acquired, which may be newer than the snapshot React read (a
					// reference's members bind after the first render): its calls bring only later changes.
					changed();
				},
				() => {},
			);
			return () => abort.abort();
		},
		snapshot: () => {
			if (source === undefined) return undefined;
			try {
				return source.value;
			} catch {
				return undefined;
			}
		},
	};
}
