// A component's failure line: what a refused write says (`text`, as `useAction` gives it) or what a refused list's
// failure says (`failure`, rendered with `useErrorText`), in the reader's language, marked for the tests
// (`data-things-error`); nothing while there is neither.

import { useErrorText, useMessages } from "@earendil-works/p4/v1/web";
import { page } from "./page-messages.ts";
import styles from "./page-parts.module.css";

/** The failure line of `text` (a call's), else of `failure` (a list's); nothing for neither. */
export function ActionError({ text, failure }: { readonly text?: string; readonly failure?: unknown }) {
	const { t } = useMessages(page);
	const errorText = useErrorText();
	const said = text ?? (failure === undefined ? undefined : errorText(failure));
	if (said === undefined) return null;
	return (
		<p className={styles.error} data-things-error="">
			{t("failed", said)}
		</p>
	);
}
