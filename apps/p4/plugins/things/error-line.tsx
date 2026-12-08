// `ErrorLine`, behind `/v1/web`'s token: the one failure line of the page, under the control whose act failed: what a refused call
// says (`text`, as `useAction` gives it, the server's words in the reader's language) or what a refused list's failure
// says (`failure`, rendered with `useErrorText`); its words whole, wrapping where its place is narrow, in the negative
// colour, announced as an alert, marked for the tests (`data-error-line`); nothing while there is neither.

import { useErrorText } from "@earendil-works/p4/v1/web";
import styles from "./error-line.module.css";

/** The failure line of `text` (a call's), else of `failure` (a list's); nothing for neither. */
export function ErrorLine({ text, failure }: { readonly text?: string; readonly failure?: unknown }) {
	const errorText = useErrorText();
	const said = text ?? (failure === undefined ? undefined : errorText(failure));
	if (said === undefined) return null;
	return (
		<p className={styles.line} data-error-line="" role="alert">
			{said}
		</p>
	);
}
