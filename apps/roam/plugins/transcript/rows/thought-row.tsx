// An answer's thinking as a row of its own (detail 3 and 4): a line like a run's, "Thought", closed at 3, open at 4.
// An answer of only thinking reports itself shown, as an answer row does.

import { Collapsible, Text, Ticker } from "@earendil-works/elanor-react";
import type { EpochMs } from "@earendil-works/pi-roam/v1";
import { type AssistantMessage, type EntryRecord, ExpandMoreIcon } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useRef } from "react";
import { ThoughtIcon, ThoughtWords } from "../call-words.tsx";
import { answerOf } from "../content.ts";
import { useTranscript } from "../transcript-context.ts";
import { useLineAtRest } from "./line-at-rest.ts";
import styles from "./rows.module.css";

/** Answer `entry`'s thinking, open at first with `open` (keyed by it: `open` never changes for one mount). */
export function ThoughtRow(props: {
	readonly entry: EntryRecord;
	readonly open: boolean;
	readonly answeredAt: EpochMs | undefined;
}) {
	const { entry, open, answeredAt } = props;
	const { shown } = useTranscript();
	const root = useRef<HTMLDivElement>(null);
	useEffect(
		() => (answeredAt === undefined || root.current === null ? undefined : shown.watch(root.current, answeredAt)),
		[shown, answeredAt],
	);
	const line = useLineAtRest(false, false);
	return (
		// Its host keys it by its first state (`row-view.tsx`): the reader's level changed, the whole row mounts anew
		// (open or closed with it), and its watch with it.
		<Collapsible.Root ref={root} defaultOpen={open} className={styles.thoughtRow}>
			<Ticker.Root active={false} live={false}>
				<Ticker.Line {...line} data-transcript-thought-row="" render={(line) => <Collapsible.Trigger {...line} />}>
					<Ticker.Viewport>
						<Ticker.Item value="thought">
							<ThoughtIcon />
							<ThoughtWords streaming={false} />
						</Ticker.Item>
					</Ticker.Viewport>
					<Ticker.End aria-hidden>
						<ExpandMoreIcon className={styles.fold} />
					</Ticker.End>
				</Ticker.Line>
			</Ticker.Root>
			<Collapsible.Panel>
				<Text className={styles.thinking}>{answerOf(entry.model![0] as AssistantMessage).thinking.trim()}</Text>
			</Collapsible.Panel>
		</Collapsible.Root>
	);
}
