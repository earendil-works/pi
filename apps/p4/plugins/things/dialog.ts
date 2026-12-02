// A component that is a dialog (the add dialog, Invite, a confirm, What is here's sheet): its sheet opens when it
// mounts and its owner's `onClose` runs once when the sheet closes (Back, Escape, its close button through `close()`)
// or its opening is cancelled (Back before it showed), so
// `{adding && <AddThing ... onClose={() => setAdding(false)} />}` is Back-correct as written.

import { type Sheet, useSheet } from "@earendil-works/p4/v1/web";
import { useEffect, useRef } from "react";

/**
 * The dialog's sheet: open from its mount; `onClose` once, when it closed, or when its opening was cancelled before it
 * showed (Back before its first paint).
 */
export function useDialog(onClose: () => void): { readonly sheet: Sheet; readonly open: boolean } {
	const sheet = useSheet();
	const asked = useRef(false);
	const ended = useRef(false);
	const closed = useRef(onClose);
	closed.current = onClose;
	// biome-ignore lint/correctness/useExhaustiveDependencies: opened once, at the mount.
	useEffect(() => sheet.open(DIALOG), []);
	const open = sheet.isOpen(DIALOG);
	const opening = sheet.isOpening(DIALOG);
	useEffect(() => {
		if (open || opening) asked.current = true;
		else if (asked.current && !ended.current) {
			ended.current = true;
			closed.current();
		}
	}, [open, opening]);
	return { sheet, open };
}

/** The dialog's one sheet id (ids are each hook's own). */
const DIALOG = "dialog";
