// Where something happened to the conversation, not in it (Elanor's Marker).
// A compaction is one marker from "Compacting context…" (the live tail's row) to "Context compacted" (its committed
// entry's row, keyed alike), so its end is announced.

import { Marker, Text } from "@earendil-works/elanor-react";
import { CompressIcon, MoveUpIcon, RestartAltIcon, StopCircleIcon, useMessages } from "@earendil-works/p4/v1/web";
import type { ComponentType } from "react";
import { messages } from "../messages.ts";
import type { MarkerKind } from "../rows.ts";
import styles from "./marker-row.module.css";

/** Each mark's icon (its words are the message of its name). */
const ICONS: Record<MarkerKind, ComponentType> = {
	compacted: CompressIcon,
	handoff: MoveUpIcon,
	reset: RestartAltIcon,
	stopped: StopCircleIcon,
};

/** A marker of `marks`, with the note below it for a handoff; `active` only while a compaction runs. */
export function MarkerRow({
	marks,
	active,
	text,
}: {
	readonly marks: MarkerKind;
	readonly active: boolean;
	readonly text?: string | undefined;
}) {
	const { t } = useMessages(messages);
	const Icon = ICONS[marks];
	const marker = (
		<Marker.Root data-transcript-marker={marks} placement={marks === "stopped" ? "start" : "center"} active={active}>
			<Marker.Label>
				<Icon />
				{active ? t("compacting") : t(marks)}
			</Marker.Label>
		</Marker.Root>
	);
	if (text === undefined || text === "") return marker;
	return (
		<div>
			{marker}
			<Text className={styles.handoff} data-transcript-handoff-text="">
				{text}
			</Text>
		</div>
	);
}
