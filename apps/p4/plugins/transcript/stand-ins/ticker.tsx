// STAND-IN for Elanor's Ticker (Max's specs name it for the agent's work; replaced by Elanor's component once it has
// one). A turn's run of tool calls as one quiet row: its words (the cards' summaries: "Ran 4 commands, edited 2
// files"), a spinner word while a call runs, the count of failures; pressed, it opens to the calls, which the
// transcript draws as rows of their own (virtualized like any row). Built from Elanor's `Collapsible` trigger and text.

import { Collapsible } from "@earendil-works/elanor-react";
import { ExpandLessIcon, ExpandMoreIcon, StepsIcon } from "@earendil-works/p4/v1/web";
import styles from "./stand-ins.module.css";

/** The activity row: its words, whether a call runs, and its open state (`onOpen` toggles it). */
export function Ticker(props: {
	readonly words: string;
	readonly running: boolean;
	readonly failures?: string;
	readonly open: boolean;
	readonly onOpen: (open: boolean) => void;
}) {
	return (
		<Collapsible.Root open={props.open} onOpenChange={props.onOpen}>
			<Collapsible.Trigger
				className={styles.ticker}
				data-transcript-activity=""
				data-running={props.running ? "" : undefined}
			>
				<span className={styles.tickerIcon} aria-hidden="true">
					<StepsIcon />
				</span>
				<span className={styles.tickerWords}>{props.words}</span>
				{props.failures === undefined ? null : <span className={styles.tickerFailures}>{props.failures}</span>}
				<span className={styles.tickerIcon} aria-hidden="true">
					{props.open ? <ExpandLessIcon /> : <ExpandMoreIcon />}
				</span>
			</Collapsible.Trigger>
		</Collapsible.Root>
	);
}
