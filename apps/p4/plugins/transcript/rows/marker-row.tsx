// Where something happened to the conversation (the Marker stand-in): the context compacted, handed off or begun anew
// (with rules), a run stopped (without), and "Compacting context…" breathing while a compaction runs.

import { CompressIcon, MoveUpIcon, RestartAltIcon, StopCircleIcon, useMessages } from "@earendil-works/p4/v1/web";
import { messages } from "../messages.ts";
import type { MarkerKind } from "../rows.ts";
import { Marker } from "../stand-ins/marker.tsx";

/** A committed marker. */
export function MarkerRow({ marks }: { readonly marks: MarkerKind }) {
	const { t } = useMessages(messages);
	switch (marks) {
		case "compacted":
			return (
				<Marker icon={<CompressIcon />} rules>
					{t("compacted")}
				</Marker>
			);
		case "handoff":
			return (
				<Marker icon={<MoveUpIcon />} rules>
					{t("handoff")}
				</Marker>
			);
		case "reset":
			return (
				<Marker icon={<RestartAltIcon />} rules>
					{t("reset")}
				</Marker>
			);
		case "stopped":
			return (
				<Marker icon={<StopCircleIcon />} rules={false}>
					{t("stopped")}
				</Marker>
			);
	}
}

/** A compaction running. */
export function CompactingRow() {
	const { t } = useMessages(messages);
	return (
		<Marker icon={<CompressIcon />} rules live>
			{t("compacting")}
		</Marker>
	);
}
