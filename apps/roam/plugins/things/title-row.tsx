// `TitleRow`, behind `/v1/web`'s token: the title row of a screen drawn in a pane's content (a placed session frame's
// header), where no title bar names it.
// The row stays one line, as tall as its buttons: on a desktop the `line` gives way before the title; the title block
// gives way first (truncated), every button keeps its size.

import { Heading } from "@earendil-works/elanor-react";
import type { TitleRowProps } from "@earendil-works/pi-roam/v1/web/kit";
import styles from "./title-row.module.css";

/** A screen's title row (see the file's head); `level` its heading's level (the page's own, 1; in an app, 2). */
export function TitleRow({ mark, name, title, line, actions, level, data }: TitleRowProps) {
	return (
		<div className={styles.row} {...data}>
			<div className={styles.block}>
				<span className={styles.line}>
					{mark}
					<Heading className={styles.title} level={level} size={6}>
						<span className={styles.name}>{title ?? name}</span>
					</Heading>
				</span>
				{line === undefined ? null : <span className={styles.aside}>{line}</span>}
			</div>
			{actions}
		</div>
	);
}
