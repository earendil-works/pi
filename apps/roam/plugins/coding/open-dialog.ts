// Closing the one dialog a part of the coding app shows (its rail row's menu, a settings section, a row of Other things
// here): a dialog's close clears the open dialog only while it is still that one, so a dialog ending late (the add
// sheet's make answering after the person opened Use the one above again's confirm) leaves the dialog opened since.

import type { Dispatch, SetStateAction } from "react";

/** The close of dialog `which`: clears the open dialog only while that is still `which` (see the file's head). */
export function closeOf<T>(setDialog: Dispatch<SetStateAction<T | undefined>>, which: NoInfer<T>): () => void {
	return () => setDialog((open) => (open === which ? undefined : open));
}
