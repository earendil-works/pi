// `ErrorLine`, behind `/v1/web`'s token: the page's one failure line, under the control whose act failed.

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
