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
import { FailedRow, QueuedRow, RunFailedRow } from "./live-rows.tsx";
import { MarkerRow } from "./marker-row.tsx";
import { LiveNestedRow, NestedRow } from "./nested-row.tsx";
import { ResultsRow } from "./results-row.tsx";
import { StepRow } from "./step-row.tsx";
import { ThoughtRow } from "./thought-row.tsx";
import { UserRow } from "./user-row.tsx";

/** `row`, by its kind. */
export const RowView = memo(function RowView({
	row,
	expand,
}: {
	readonly row: AnyRow;
	readonly expand?: object | undefined;
}) {
	switch (row.kind) {
		case "edge":
			return <EdgeRow />;
		case "gap":
			return <GapRow gap={row.gap} />;
		case "user":
			return <UserRow entry={row.entry} expand={expand} />;
		case "answer":
			return <AnswerRow entry={row.entry} final={row.final} alone={row.alone} />;
		case "activity":
			return (
				<ActivityRow line={row.key} steps={row.steps} state={row.state} after={false} answeredAt={row.answeredAt} />
			);
		case "working":
			return (
				<ActivityRow line={row.key} steps={NO_STEPS} state={row.state} after={row.after} answeredAt={undefined} />
			);
		case "call":
			return <CallRow call={row.call} />;
		case "step":
			return <StepRow call={row.call} />;
		case "thought":
			// Keyed by its first state: another detail level opens or closes the whole row, its element and the watch
			// on it together (an inner key would leave the watch on the element it replaced).
			return <ThoughtRow key={String(row.open)} entry={row.entry} open={row.open} answeredAt={row.answeredAt} />;
		case "results":
			return <ResultsRow results={row.results} inline={row.placed === "inline"} />;
		case "nested":
			return <NestedRow call={row.call} toolCall={row.toolCall} />;
		case "live-nested":
			return <LiveNestedRow parent={row.parent} toolCall={row.toolCall} />;
		case "entry":
			return <EntryRow entry={row.entry} expand={expand} />;
		case "marker":
			return <MarkerRow marks={row.marks} active={false} text={row.handoffText} />;
		case "failed":
			return <FailedRow entry={row.entry} />;
		case "streaming":
			return <StreamingRow id={row.key} alone={row.alone} />;
		case "queued":
			return <QueuedRow item={row.item} />;
		case "compacting":
			return <MarkerRow marks="compacted" active />;
		case "run-failed":
			return <RunFailedRow />;
	}
});
