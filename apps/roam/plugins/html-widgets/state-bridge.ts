// A widget's state in its frame (`pi.state`): a replica of the widget's state with the frame's own unconfirmed changes
// on top. Bundled with Chord Delta's draft (`track`) into `state-bridge.generated.ts` (`build-state-bridge.ts`), part of
// the plugin's web bundle; the view posts its code into the frame, and the inline bridge (`frame.ts`) runs it, gives it
// the channel to the view and hands it what the widget asked of `pi.state` meanwhile.
//
// A change runs the widget's function on a Delta draft of what the frame shows, posts the ops it recorded, then shows
// them: posted before any watcher runs, so a watcher that changes the state again posts after it, in order. It stays on
// top of every value the server pushes until the server said which revision holds it and a pushed value is at least
// that revision; refused, it is dropped and the promise rejects. Each change is replayed on its own over a pushed value:
// one that doesn't apply there (another person removed what it changes, or a change of the frame's it built on was
// refused) is not drawn, the others are. A posted change is settled only by its own answer, never by a replay: the
// server applies it to its own state, which may well take it. A widget only draws from `watch` and changes through
// `change`: the optimism is this module's.

import { applyImmutable, type Draft, type Op, track } from "@earendil-works/chord/delta";
import type { Static } from "@earendil-works/pi-roam/v1";
import type { WidgetStateValue } from "./contract.ts";

/** A widget's state: one JSON object. */
type State = Static<typeof WidgetStateValue>;

/** What the inline bridge gives: post to the view, and hear what it posts (already checked to be this channel's). */
type StateChannel = {
	readonly post: (message: Record<string, unknown>) => void;
	readonly listen: (heard: (message: Record<string, unknown>) => void) => void;
};

/** What `watch` hands its function besides the value: how many of the frame's changes the server hasn't confirmed. */
export type StateInfo = { readonly pending: number };

/** The `pi.state` a widget uses. */
export type WidgetStateApi = {
	/** The state as shown: the server's with the frame's unconfirmed changes on top; `undefined` until it loaded. */
	readonly value: State | undefined;
	/** How many of the frame's changes the server hasn't confirmed. */
	readonly pending: number;
	/** The state as shown, once it loaded. */
	get(): Promise<State>;
	/** Calls `watcher` with the state as shown now (once loaded) and after every change; answers what stops it. */
	watch(watcher: (state: State, info: StateInfo) => void): () => void;
	/** Changes the state through a draft: shown at once, settled when the server applied it, rejected when refused. */
	change(change: (draft: Draft<State>) => void): Promise<void>;
};

/** A change of the frame's own, until the server holds it: its ops, and the revision that holds them once confirmed. */
type Batch = {
	readonly id: string;
	readonly ops: readonly Op[];
	revision: number | undefined;
	readonly resolve: () => void;
	readonly reject: (error: Error) => void;
};

/** The state of a widget's frame on `channel` (see the file's head). */
export function stateBridge(channel: StateChannel): WidgetStateApi {
	let server: State | undefined;
	let revision = 0;
	let shown: State | undefined;
	const batches: Batch[] = [];
	const watchers = new Set<(state: State, info: StateInfo) => void>();
	const loaded: ((state: State) => void)[] = [];
	let changes = 0;
	// Bumped at every showing: a watcher that changed the state meanwhile showed a newer one, which the watchers left
	// already got, so the older showing stops there.
	let showings = 0;
	const unconfirmed = () => batches.filter((batch) => batch.revision === undefined).length;
	const tell = (state: State) => {
		const showing = ++showings;
		const info = { pending: unconfirmed() };
		for (const watcher of [...watchers]) {
			if (showing !== showings) return;
			try {
				watcher(state, info);
			} catch (error) {
				// The widget's own error: its console, which the bridge reports.
				console.error(error);
			}
		}
	};
	const show = () => {
		if (server === undefined) return;
		// A confirmed change the server's value holds is in it: no longer on top.
		for (let at = batches.length - 1; at >= 0; at -= 1) {
			const held = batches[at]!.revision;
			if (held !== undefined && held <= revision) batches.splice(at, 1);
		}
		let value = server;
		for (const batch of batches) {
			try {
				value = applyImmutable(value, batch.ops);
			} catch {
				// Not drawn over this value; its answer still settles it.
			}
		}
		shown = value;
		tell(shown);
	};
	channel.listen((message) => {
		if (message.kind === "state") {
			server = message.value as State;
			revision = message.revision as number;
			show();
			for (const resolve of loaded.splice(0)) resolve(shown!);
			return;
		}
		if (message.kind === "changed") {
			const at = batches.findIndex((batch) => batch.id === message.id);
			if (at < 0) return;
			const batch = batches[at]!;
			if (message.ok === true) {
				batch.revision = message.revision as number;
				batch.resolve();
			} else {
				batches.splice(at, 1);
				batch.reject(new Error(String(message.error)));
			}
			show();
		}
	});
	const get = (): Promise<State> =>
		shown !== undefined ? Promise.resolve(shown) : new Promise((resolve) => loaded.push(resolve));
	return {
		get value() {
			return shown;
		},
		get pending() {
			return unconfirmed();
		},
		get,
		watch(watcher) {
			watchers.add(watcher);
			if (shown !== undefined) watcher(shown, { pending: unconfirmed() });
			return () => {
				watchers.delete(watcher);
			};
		},
		change(change) {
			// Before the state loaded, the change waits for it; after, it is drawn before this call returns.
			if (shown === undefined) return get().then(() => this.change(change));
			const draft = track(shown).beginChange();
			try {
				change(draft.state);
			} catch (error) {
				draft.abort();
				return Promise.reject(error);
			}
			const prepared = draft.prepare();
			const ops = prepared.ops;
			prepared.abort();
			if (ops.length === 0) return Promise.resolve();
			changes += 1;
			const id = String(changes);
			const settled = new Promise<void>((resolve, reject) => {
				batches.push({ id, ops, revision: undefined, resolve, reject });
			});
			channel.post({ kind: "change", id, ops });
			show();
			return settled;
		},
	};
}
