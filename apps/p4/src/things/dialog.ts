// A component that is a dialog (the add dialog, Invite, a confirm, a row's sheet): its sheet opens when it
// mounts and its owner's `onClose` runs once when the sheet ends (Back, Escape, its close button through `close()`, its
// opening cancelled by Back before it showed, or ignored while another sheet was opening), so
// `{adding && <AddThing ... onClose={() => setAdding(false)} />}` is Back-correct as written.

import { type Sheet, useSheet } from "@earendil-works/p4/v1/web";
import { useEffect, useInsertionEffect, useMemo, useRef } from "react";

/** The dialog's sheet: open from its mount; `onClose` once its sheet ended (closed, cancelled, or never opened). */
export function useDialog(onClose: () => void): { readonly sheet: Sheet; readonly open: boolean } {
	const sheet = useSheet();
	const closed = useRef(onClose);
	// Written at commit, before any layout effect (a child's closing the dialog from its own gets this commit's): a render
	// React abandons never hands its `onClose` to a sheet that ends later.
	useInsertionEffect(() => {
		closed.current = onClose;
	});
	// `open` is one function for the component's life: opened once, at the mount.
	const { open: openSheet } = sheet;
	useEffect(() => openSheet(DIALOG, { ended: () => closed.current() }), [openSheet]);
	const open = sheet.isOpen(DIALOG);
	return useMemo(() => ({ sheet, open }), [sheet, open]);
}

/** The dialog's one sheet id (ids are each hook's own). */
const DIALOG = "dialog";
