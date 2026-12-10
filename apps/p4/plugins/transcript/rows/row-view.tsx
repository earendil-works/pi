// One row of the list, drawn by its kind's component; memoized by the row object, so an unchanged row (the row cache
// keeps it the same object) never renders again. A live row and the committed row that takes its place under the same
// key (a run's line, a compaction's marker) are the same component, so their element stays.

import { memo } from "react";
import type { AnyRow } from "../rows.ts";
import { ActivityRow, NO_STEPS } from "./activity-row.tsx";
import { AnswerRow, StreamingRow } from "./answer-row.tsx";
import { CallRow } from "./call-row.tsx";
import { EdgeRow, GapRow } from "./edge-row.tsx";
import { EntryRow } from "./entry-row.tsx";
import { FailedRow, QueuedRow, RunFailedRow, ThoughtRow } from "./live-rows.tsx";
import { MarkerRow } from "./marker-row.tsx";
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
			return <UserRow entry={row.entry} open={row.open} rowKey={row.key} />;
		case "answer":
			return <AnswerRow entry={row.entry} final={row.final} />;
		case "activity":
			return (
				<ActivityRow
					steps={row.steps}
					open={row.open}
					state={row.state}
					after={false}
					answeredAt={row.answeredAt}
				/>
			);
		case "working":
			return (
				<ActivityRow steps={NO_STEPS} open={false} state={row.state} after={row.after} answeredAt={undefined} />
			);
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
			return <MarkerRow marks={row.marks} active={false} />;
		case "failed":
			return <FailedRow entry={row.entry} />;
		case "streaming":
			return <StreamingRow />;
		case "queued":
			return <QueuedRow item={row.item} />;
		case "compacting":
			return <MarkerRow marks="compacted" active />;
		case "run-failed":
			return <RunFailedRow />;
	}
});
