// The coding app's rail (target §20): the levels below Coding and their sessions, rendered from what the app's frame
// holds (`rail-tree.tsx`: World rows only, never an agent thing or a transcript, so it never starts a worker; nothing
// held here, so a drawer closed and reopened sends nothing). At the top "+ New" at the rail's root (`NewButton`, what
// it made opening in the app), then the Active section (`rail-active.tsx`), then the levels. Each level's row navigates to its
// full path, keeping the app (no `Locate` per click).

import { NewButton, useMessages } from "@earendil-works/p4/v1/web";
import styles from "./coding.module.css";
import { messages } from "./messages.ts";
import { RailActive } from "./rail-active.tsx";
import { RailLevel } from "./rail-level.tsx";
import { useRailTree } from "./rail-tree.tsx";

/** The rail of the app's frame around it. */
export function Rail() {
	const { t } = useMessages(messages);
	const { root, rootPath } = useRailTree();
	return (
		<nav aria-label={t("rail")} className={styles.rail} data-coding-rail={root}>
			<div className={styles.railActions}>
				<NewButton opens workspace={root} />
			</div>
			<RailActive />
			<RailLevel path={rootPath} workspace={root} />
		</nav>
	);
}
