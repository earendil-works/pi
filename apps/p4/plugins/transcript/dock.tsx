// The conversation's dock on the page (Max's Transcript spec, "Dock"; `TranscriptDock` of contract.web.ts,
// `dock.module.css`): the area below the transcript's list that holds the subagents' bar and the composer.

import { InColumn } from "./column.tsx";
import type { TranscriptDockProps } from "./contract.web.ts";
import styles from "./dock.module.css";

/** `TranscriptDock`'s implementation: `children` in the conversation's column below the list, its foot below them. */
export function TranscriptDockView({ children }: TranscriptDockProps) {
	return (
		<InColumn>
			<div className={styles.dock} data-main-foot="">
				{children}
			</div>
		</InColumn>
	);
}
