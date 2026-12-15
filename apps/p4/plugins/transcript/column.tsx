// The conversation's column on the page (Max's Transcript spec, "Column"; `column.module.css`): the transcript's own
// lines outside its list (loading, a denial, a failure) stand in it, where its rows stand.

import type { ReactNode } from "react";
import styles from "./column.module.css";

/** `children` in the transcript's column, as its rows stand. */
export function InColumn({ children }: { readonly children: ReactNode }) {
	return (
		<div className={styles.host}>
			<div className={styles.column}>{children}</div>
		</div>
	);
}
