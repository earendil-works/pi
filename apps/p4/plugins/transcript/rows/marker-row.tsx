// Where something happened to the conversation, not in it (Elanor's Marker): between rules where the model's context
// changed (compacted, handed off, begun anew), at the start where a run's course changed (stopped). A compaction is
// one marker from "Compacting context…", breathing while it runs (the live tail's row), to "Context compacted" (its
// committed entry's row, keyed alike: `afterKey`), so its end is announced.

import { Marker } from "@earendil-works/elanor-react";
import { CompressIcon, MoveUpIcon, RestartAltIcon, StopCircleIcon, useMessages } from "@earendil-works/p4/v1/web";
import type { ComponentType } from "react";
import { messages } from "../messages.ts";
import type { MarkerKind } from "../rows.ts";

/** Each mark's icon (its words are the message of its name). */
const ICONS: Record<MarkerKind, ComponentType> = {
	compacted: CompressIcon,
	handoff: MoveUpIcon,
	reset: RestartAltIcon,
	stopped: StopCircleIcon,
};

/** A marker of `marks`; `active` while what it says still goes on (only a compaction running is). */
export function MarkerRow({ marks, active }: { readonly marks: MarkerKind; readonly active: boolean }) {
	const { t } = useMessages(messages);
	const Icon = ICONS[marks];
	return (
		<Marker.Root data-transcript-marker={marks} placement={marks === "stopped" ? "start" : "center"} active={active}>
			<Marker.Label>
				<Icon />
				{active ? t("compacting") : t(marks)}
			</Marker.Label>
		</Marker.Root>
	);
}
