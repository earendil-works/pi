// How the shown terminal's view is connected, as the view tells it (`TerminalView`'s `onState`: the connection's
// state, or `failed` once it can't be shown at all) and the pane's footer says it: the last state told, with its terminal, outside the pane's own state, so a state told (a reattach's every
// try tells one) renders only the footer, and only when it changed.

import type { ConnectionState } from "@earendil-works/p4/v1";
import { useState, useSyncExternalStore } from "react";
import type { TerminalId } from "./contract.ts";

/** How a view stands: its connection's state, or `failed` (it can't be shown: nothing draws it, or its attach refused). */
export type ViewState = ConnectionState | "failed";

/** The last connection state a view told (see the file's head). */
export class ViewConnection {
	#told: { readonly terminal: TerminalId; readonly state: ViewState } | undefined;
	readonly #listeners = new Set<() => void>();

	/** `terminal`'s view is `state` now: what the footer reads changes only when it differs. A property: views keep it. */
	readonly tell = (terminal: TerminalId, state: ViewState): void => {
		if (this.#told?.terminal === terminal && this.#told.state === state) return;
		this.#told = { terminal, state };
		for (const changed of this.#listeners) changed();
	};

	/** `terminal`'s view's state: the last one it told, `connecting` until it told one. */
	stateOf(terminal: TerminalId): ViewState {
		return this.#told?.terminal === terminal ? this.#told.state : "connecting";
	}

	/** Subscribes `changed` to every state told that differs (`useSyncExternalStore`). */
	readonly subscribe = (changed: () => void): (() => void) => {
		this.#listeners.add(changed);
		return () => this.#listeners.delete(changed);
	};
}

/** The pane's `ViewConnection`: one for its life. */
export function useViewConnection(): ViewConnection {
	const [connection] = useState(() => new ViewConnection());
	return connection;
}

/** How `terminal`'s view is connected (see `ViewConnection.stateOf`). */
export function useConnectionOf(connection: ViewConnection, terminal: TerminalId): ViewState {
	return useSyncExternalStore(connection.subscribe, () => connection.stateOf(terminal));
}
