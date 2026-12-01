// A component that is a dialog (the add dialog, Invite, a confirm, What is here's sheet): its sheet opens when it
// mounts and its owner's `onClose` runs when the sheet closes (Back, Escape, its close button through `close()`), so
// `{adding && <AddThing ... onClose={() => setAdding(false)} />}` is Back-correct as written.

import { type Sheet, useSheet } from "@earendil-works/p4/v1/web";
import { useEffect, useRef } from "react";

/** The dialog's sheet: open from its mount; `onClose` once it closed. */
export function useDialog(onClose: () => void): { readonly sheet: Sheet; readonly open: boolean } {
	const sheet = useSheet();
	const opened = useRef(false);
	const closed = useRef(onClose);
	closed.current = onClose;
	// biome-ignore lint/correctness/useExhaustiveDependencies: opened once, at the mount.
	useEffect(() => sheet.open(DIALOG), []);
	const open = sheet.isOpen(DIALOG);
	useEffect(() => {
		if (open) opened.current = true;
		else if (opened.current) closed.current();
	}, [open]);
	return { sheet, open };
}

/** The dialog's one sheet id (ids are each hook's own). */
const DIALOG = "dialog";
