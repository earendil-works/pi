// A component that is a dialog (the add dialog, Invite, a confirm, What is here's sheet): its sheet opens when it
// mounts and its owner's `onClose` runs once when the sheet ends (Back, Escape, its close button through `close()`, its
// opening cancelled by Back before it showed, or ignored while another sheet was opening), so
// `{adding && <AddThing ... onClose={() => setAdding(false)} />}` is Back-correct as written.

import { type Sheet, useSheet } from "@earendil-works/p4/v1/web";
import { useEffect, useRef } from "react";

/** The dialog's sheet: open from its mount; `onClose` once its sheet ended (closed, cancelled, or never opened). */
export function useDialog(onClose: () => void): { readonly sheet: Sheet; readonly open: boolean } {
	const sheet = useSheet();
	const closed = useRef(onClose);
	closed.current = onClose;
	// biome-ignore lint/correctness/useExhaustiveDependencies: opened once, at the mount.
	useEffect(() => sheet.open(DIALOG, { ended: () => closed.current() }), []);
	return { sheet, open: sheet.isOpen(DIALOG) };
}

/** The dialog's one sheet id (ids are each hook's own). */
const DIALOG = "dialog";
