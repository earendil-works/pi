// The built-in `ComposerFooterView`: the session composer's footer row, the model and thinking pickers at its start,
// where the conversation works and its figures at its end (composer-footer.module.css).

import styles from "./composer-footer.module.css";
import type { ComposerFooterViewProps } from "./contract.web.ts";

/** The row over its parts (see the file's head). */
export function ComposerFooterImpl({ pickers, location, figures }: ComposerFooterViewProps) {
	return (
		<>
			<div className={styles.pickers}>{pickers}</div>
			<div className={styles.details}>
				{location}
				{figures}
			</div>
		</>
	);
}
