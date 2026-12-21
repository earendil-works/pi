// How the shown terminal's view stands, as the view tells it and the pane's footer says it: its connection, and Fit
// while the terminal's size isn't the view's box (a person who acts, another page driving the size).
// Kept outside the pane's own state, so a state told (a reattach's every try tells one) renders only the footer, and
// only when it changed.

import type { ConnectionState } from "@earendil-works/pi-roam/v1";
import { useState, useSyncExternalStore } from "react";
import type { TerminalId } from "./contract.ts";

/** How a view stands: its connection's state, or `failed` (it can't be shown: nothing draws it, or its attach refused). */
export type ViewState = ConnectionState | "failed";

/** The last connection state and Fit a view told (see the file's head). */
export class ViewConnection {
	#told: { readonly terminal: TerminalId; readonly state: ViewState } | undefined;
	#fit: { readonly terminal: TerminalId; readonly fit: () => void } | undefined;
	readonly #listeners = new Set<() => void>();

	/** `terminal`'s view is `state` now: what the footer reads changes only when it differs. A property: views keep it. */
	readonly tell = (terminal: TerminalId, state: ViewState): void => {
		if (this.#told?.terminal === terminal && this.#told.state === state) return;
		this.#told = { terminal, state };
		this.#changed();
	};

	/**
	 * `terminal`'s view offers `fit` now (none: it fits, or its person watches): the footer's Fit changes only when it
	 * differs. A property: views keep it.
	 */
	readonly offer = (terminal: TerminalId, fit: (() => void) | undefined): void => {
		if (fit === undefined ? this.#fit?.terminal !== terminal : this.#fit?.fit === fit) return;
		this.#fit = fit === undefined ? undefined : { terminal, fit };
		this.#changed();
	};

	/** `terminal`'s view's state: the last one it told, `connecting` until it told one. */
	stateOf(terminal: TerminalId): ViewState {
		return this.#told?.terminal === terminal ? this.#told.state : "connecting";
	}

	/** `terminal`'s view's Fit, while it offers one. */
	fitOf(terminal: TerminalId): (() => void) | undefined {
		return this.#fit?.terminal === terminal ? this.#fit.fit : undefined;
	}

	/** Subscribes `changed` to every state or Fit told that differs (`useSyncExternalStore`). */
	readonly subscribe = (changed: () => void): (() => void) => {
		this.#listeners.add(changed);
		return () => this.#listeners.delete(changed);
	};

	#changed(): void {
		for (const changed of this.#listeners) changed();
	}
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

/** `terminal`'s view's Fit, while it offers one (see `ViewConnection.fitOf`). */
export function useFitOf(connection: ViewConnection, terminal: TerminalId): (() => void) | undefined {
	return useSyncExternalStore(connection.subscribe, () => connection.fitOf(terminal));
}
