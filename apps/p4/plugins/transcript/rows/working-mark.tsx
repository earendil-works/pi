// The sign of a working agent (`WorkingMark` of contract.web.ts): pi's braille comet, running while its agent works,
// still and grey at rest. Its look: working-mark.module.css.

import type { WorkingMarkProps } from "../contract.web.ts";
import styles from "./working-mark.module.css";

/** The comet: see the file's head (the component behind `WorkingMark`'s token). */
export function WorkingMarkView({ working, className }: WorkingMarkProps) {
	return (
		<span
			aria-hidden
			className={className === undefined ? styles.mark : `${styles.mark} ${className}`}
			data-working={working ? "" : undefined}
		/>
	);
}
