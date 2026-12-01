// A component's failure line: what a refused write or a refused list says, in the reader's language (`useErrorText`),
// marked for the tests (`data-things-error`); nothing while there is none.

import { useErrorText, useMessages } from "@earendil-works/p4/v1/web";
import { page } from "./page-messages.ts";
import styles from "./page-parts.module.css";

/** `error` (a call's text, or a failure to say) as the component's failure line; nothing for none. */
export function ActionError({ error }: { readonly error: string | { readonly failure: unknown } | undefined }) {
	const { t } = useMessages(page);
	const errorText = useErrorText();
	if (error === undefined) return null;
	return (
		<p className={styles.error} data-things-error="">
			{t("failed", typeof error === "string" ? error : errorText(error.failure))}
		</p>
	);
}
