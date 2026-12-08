// One row of the list, drawn by its kind's component; memoized by the row object, so an unchanged row (the row cache
// keeps it the same object) never renders again.

import { memo } from "react";
import type { AnyRow } from "../rows.ts";
import { ActivityRow } from "./activity-row.tsx";
import { AnswerRow, StreamingRow } from "./answer-row.tsx";
import { CallRow } from "./call-row.tsx";
import { EdgeRow, GapRow } from "./edge-row.tsx";
import { EntryRow } from "./entry-row.tsx";
import { FailedRow, QueuedRow, RunFailedRow, ThoughtRow } from "./live-rows.tsx";
import { CompactingRow, MarkerRow } from "./marker-row.tsx";
import { LiveNestedRow, NestedRow } from "./nested-row.tsx";
import { UserRow } from "./user-row.tsx";

/** `row`, by its kind. */
export const RowView = memo(function RowView({ row }: { readonly row: AnyRow }) {
	switch (row.kind) {
		case "edge":
			return <EdgeRow />;
		case "gap":
			return <GapRow gap={row.gap} />;
		case "user":
			return <UserRow entry={row.entry} />;
		case "answer":
			return <AnswerRow entry={row.entry} final={row.final} />;
		case "activity":
			return <ActivityRow rowKey={row.key} calls={row.calls} open={row.open} />;
		case "call":
			return <CallRow call={row.call} />;
		case "nested":
			return <NestedRow call={row.call} toolCall={row.toolCall} />;
		case "live-nested":
			return <LiveNestedRow parent={row.parent} toolCall={row.toolCall} />;
		case "thought":
			return <ThoughtRow entry={row.entry} />;
		case "entry":
			return <EntryRow entry={row.entry} />;
		case "marker":
			return <MarkerRow marks={row.marks} />;
		case "failed":
			return <FailedRow entry={row.entry} />;
		case "streaming":
			return <StreamingRow />;
		case "queued":
			return <QueuedRow item={row.item} />;
		case "compacting":
			return <CompactingRow />;
		case "run-failed":
			return <RunFailedRow />;
	}
});
