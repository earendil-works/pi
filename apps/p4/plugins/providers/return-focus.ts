// Where the model picker's focus goes when one of its lists closes (`ModelPickerProps.returnFocus`; Ramiz's focus
// back to the composer's text in p3's max-roam): with `returnFocus` given, a pick, Escape or a press on the trigger
// sends the focus there instead of the trigger, and a pick is announced at the trigger, which a screen reader no longer
// reads; a phone's sheet gives it there once it is gone. Without it Base UI's default stays: the focus back on the
// trigger.

import {
	announce,
	type DropdownRootChangeEventReason,
	type SearchableDropdownRootChangeEventReason,
} from "@earendil-works/elanor-react";
import { useEffect, useRef } from "react";

/** Why a list closed, as its root tells it. */
type CloseReason = SearchableDropdownRootChangeEventReason | DropdownRootChangeEventReason;

/** The closes that send the focus to `returnFocus`: a pick, Escape, and a press on the trigger. */
const CLOSES_TO_FOCUS: ReadonlySet<CloseReason> = new Set<CloseReason>(["item-press", "escape-key", "trigger-press"]);

/**
 * One list's focus rule: `trigger` and `popup` are the refs of its trigger and popup; the root's `onOpenChange` calls
 * `closed`, its `onValueChange` calls `picked`, and the popup takes `finalFocus`.
 */
export function useReturnFocus(returnFocus: (() => void) | undefined) {
	const trigger = useRef<HTMLButtonElement>(null);
	const popup = useRef<HTMLDivElement>(null);
	// Moved at once, not in `finalFocus` alone: that runs only when the popup unmounts after its exit animation, and a
	// key typed meanwhile lands in the closing search and reopens the list. A microtask, because the list focuses the
	// pressed item after `onOpenChange` returns.
	const closed = (reason: CloseReason): void => {
		if (returnFocus !== undefined && CLOSES_TO_FOCUS.has(reason)) queueMicrotask(returnFocus);
	};
	// Base UI calls this on unmount, also after Tab or a press on another control moved the focus on: only a focus on
	// nothing (a press outside, unless it selected text there) or still in the popup goes back. False: `returnFocus`
	// moved it. Any other control keeps its focus, the trigger too, so `closed` handles a press on the trigger.
	const finalFocus = (): false => {
		const focused = document.activeElement;
		const onNothing = (focused === null || focused === document.body) && getSelection()?.isCollapsed !== false;
		if (onNothing || popup.current?.contains(focused)) returnFocus?.();
		return false;
	};
	const picked = (text: string): void => {
		if (returnFocus !== undefined && trigger.current !== null) announce(text, trigger.current);
	};
	return { trigger, popup, closed, picked, finalFocus: returnFocus === undefined ? undefined : finalFocus };
}

/**
 * Gives the focus to `returnFocus` once a sheet that was `open` is gone, however it closed. The sheet's frame gives the
 * focus back to what opened it as it unmounts, in a microtask its cleanup queues before this effect runs: `returnFocus`
 * runs in one queued after that.
 */
export function useReturnFocusAfter(open: boolean, returnFocus: (() => void) | undefined): void {
	const shown = useRef(false);
	useEffect(() => {
		if (open) shown.current = true;
		else if (shown.current) {
			shown.current = false;
			if (returnFocus !== undefined) queueMicrotask(returnFocus);
		}
	}, [open, returnFocus]);
}
