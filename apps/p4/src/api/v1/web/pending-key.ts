// A pending first step of a two-step key and its hint (target §21, "Commands and keys"): the dispatcher
// (`key-dispatch.ts`) holds the step while it waits for the next press; the hint, "⌘K was pressed, waiting for the next
// key", shows meanwhile, announced politely, its look the page's style sheet's (`[data-key-pending]`). A change of the
// declarations or the key rules ends the step: the keys it may complete come from bindings no longer in effect. Written with
// `createElement`: `/v1/web` loads as plain modules. Browser only.

import { useMessages, useRegistry } from "@earendil-works/chord/react";
import { createElement, type ReactNode, useEffect, useSyncExternalStore } from "react";
import { Commands, type DeclaredCommands, KeyRules, type KeyRulesValue } from "./commands.ts";
import type { IndexedKey } from "./key-bindings.ts";
import { keyMessages } from "./key-messages.ts";

/**
 * A pending first step: its text, its label for the hint, the two-step keys it may complete, and the declarations and
 * rules they come from (a step from inputs changed since completes nothing).
 */
export type Pending = {
	readonly text: string;
	readonly label: string;
	readonly chords: readonly IndexedKey[];
	readonly commands: DeclaredCommands | undefined;
	readonly rules: KeyRulesValue | undefined;
};

/** A window's pending first step and who follows it (the hint). */
export type PendingKeys = {
	readonly pending: Pending | undefined;
	readonly set: (pending: Pending | undefined) => void;
	readonly subscribe: (changed: () => void) => () => void;
};

/**
 * Each window's pending step, gone with its window. Per window, not per host: a page has one window and one host, and
 * the page stand-ins open a window per page.
 */
const pendingByWindow = new WeakMap<Window, PendingKeys>();

/** `window`'s pending step, made at the first use. */
export function pendingOf(window: Window): PendingKeys {
	let keys = pendingByWindow.get(window);
	if (keys === undefined) {
		keys = pendingKeys();
		pendingByWindow.set(window, keys);
	}
	return keys;
}

/** A pending step's holder, telling its followers each change. */
function pendingKeys(): PendingKeys {
	const listeners = new Set<() => void>();
	let pending: Pending | undefined;
	return {
		get pending() {
			return pending;
		},
		set: (next) => {
			if (next === pending) return;
			pending = next;
			for (const changed of listeners) changed();
		},
		subscribe: (changed) => {
			listeners.add(changed);
			return () => listeners.delete(changed);
		},
	};
}

/**
 * The pending step's hint; nothing while no step is pending. A step from bindings changed since (the declarations or
 * the rules) shows nothing and is ended (the dispatcher completes nothing with it either).
 */
export function KeyHint(): ReactNode {
	const keys = pendingOf(window);
	const pending = useSyncExternalStore(keys.subscribe, () => keys.pending);
	const commands = useRegistry(Commands);
	const rules = useRegistry(KeyRules);
	const shown =
		pending !== undefined && pending.commands === commands && pending.rules === rules ? pending : undefined;
	const stale = pending !== undefined && shown === undefined;
	useEffect(() => {
		if (stale) keys.set(undefined);
	}, [stale, keys]);
	const { t } = useMessages(keyMessages);
	return createElement(
		"div",
		{ "data-key-pending": shown === undefined ? undefined : "", role: "status" },
		shown === undefined ? null : t("waitingForKey", shown.label),
	);
}
