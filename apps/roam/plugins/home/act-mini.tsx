// The act head's mini square (`Mini`): the look of the thing the act is about, as its square on the map has it: the
// slot's (the thing being added, the slot's primary blue) or a thing's in the information blue (the thing the act opened).

import type { ReactNode } from "react";
import styles from "./act-mini.module.css";

/** Which look the mini square has (see the file's head). */
export type MiniKind = "slot" | "info";

/** What the mini square takes: its look and its icon. */
export type MiniProps = { readonly kind: MiniKind; readonly children: ReactNode };

/** The mini square with `children`, its icon. */
export function Mini({ kind, children }: MiniProps) {
	return (
		<span className={styles.mini} data-mini={kind}>
			{children}
		</span>
	);
}
