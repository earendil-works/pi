// A group of squares (`SquareGroup`): its label and count over a grid of things' squares (`thing-square.tsx`), 2.75rem
// each, as many across as fit (six across on a phone), or captioned squares in 6rem columns (`layout`). The returning
// Home's "Things in Global" strip; the tour's groups too (Global's things, a session's, a project's), through the
// `SquareGroup` token.

import { type ReactNode, useId } from "react";
import styles from "./square-group.module.css";

/**
 * What a group takes: its label, its count's words (none: no count), its squares (`<li>` each) and how they lie: as
 * squares (the default) or captioned (6rem columns for captioned squares).
 */
export type SquareGroupProps = {
	readonly label: string;
	readonly count?: string;
	readonly layout?: "squares" | "captioned";
	readonly children: ReactNode;
};

/** A group of squares (see the file's head). */
export function SquareGroup({ label, count, layout = "squares", children }: SquareGroupProps) {
	const id = useId();
	return (
		<section aria-labelledby={id} className={styles.group} data-square-group="">
			<div className={styles.head}>
				<h2 className={styles.label} id={id}>
					{label}
				</h2>
				{count === undefined ? null : <span className={styles.count}>{count}</span>}
			</div>
			<ol className={styles.squares} data-layout={layout}>
				{children}
			</ol>
		</section>
	);
}
