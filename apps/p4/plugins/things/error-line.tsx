// `ErrorLine`, behind `/v1/web`'s token: the one failure line of the page, under the control whose act failed: its
// `text` (a refused call's words as `useAction` gives them, or a hold's or a list's failure, already in the reader's
// language); its words whole, wrapping where its place is narrow, in the negative colour, announced as an alert, marked
// for the tests (`data-error-line`); nothing without words.

import styles from "./error-line.module.css";

/** The failure line of `text`; nothing without one. */
export function ErrorLine({ text }: { readonly text?: string }) {
	if (text === undefined) return null;
	return (
		<p className={styles.line} data-error-line="" role="alert">
			{text}
		</p>
	);
}
