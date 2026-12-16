// The conversation's column on the page (Max's Transcript spec, "Column"; `column.module.css`; `TranscriptColumn` of
// contract.web.ts): the transcript's own lines outside its list (loading, a denial, a failure) and its dock stand in
// it, where its rows stand, and so does what another plugin stands there (the coding app's start composer).

import styles from "./column.module.css";
import type { TranscriptColumnProps } from "./contract.web.ts";

/** `children` in the conversation's column, as its rows stand: `TranscriptColumn`'s implementation. */
export function InColumn({ children }: TranscriptColumnProps) {
	return (
		<div className={styles.host}>
			<div className={styles.column}>{children}</div>
		</div>
	);
}
