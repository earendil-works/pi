// Where something happened to the conversation, not in it (Elanor's Marker).
// A compaction is one marker from "Compacting context…" (the live tail's row) to "Context compacted" (its committed
// entry's row, keyed alike), so its end is announced. While it runs, a reader with Stop has its one control,
// "· Cancel" (Max's Marker spec): the compaction cancelled, its marker goes with nothing in its place, and the focus it
// had goes back to the composer (Elanor's Marker leaves that to us); one that ends while Cancel is pressed shows
// "Context compacted" as any other. A settled compaction's or handoff's marker is a button where its text can open (a
// phone's sheet, a session's tab: `useOpenContext`), as a run's line opens its steps: its words and a chevron, never the
// text itself in the transcript. The live marker and the committed one keep one Root, so the end is still announced.

import { Marker } from "@earendil-works/elanor-react";
import type { PersonId } from "@earendil-works/pi-roam/v1";
import { conversationKey } from "@earendil-works/pi-roam/v1/harness";
import type { AgentConversation } from "@earendil-works/pi-roam/v1/sessions";
import {
	type Access,
	ChevronRightIcon,
	CompressIcon,
	MoveUpIcon,
	RestartAltIcon,
	StopCircleIcon,
	useAction,
	useMe,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { type ComponentType, useRef } from "react";
import { conversationDraft, useDraftStore } from "../draft.ts";
import { messages } from "../messages.ts";
import type { AnyRow, MarkerKind } from "../rows.ts";
import { useOpenContext } from "../steps-sheet.tsx";
import { useTranscript } from "../transcript-context.ts";
import styles from "./rows.module.css";

/** Each mark's icon (its words are the message of its name). */
const ICONS: Record<MarkerKind, ComponentType> = {
	compacted: CompressIcon,
	handoff: MoveUpIcon,
	reset: RestartAltIcon,
	stopped: StopCircleIcon,
};

/** A live or committed marker. Only the label is announced when a compaction finishes. */
export function MarkerRow({ row }: { readonly row: Extract<AnyRow, { kind: "marker" | "compacting" }> }) {
	const { t } = useMessages(messages);
	const openContext = useOpenContext();
	const active = row.kind === "compacting";
	const marks = active ? "compacted" : row.marks;
	const Icon = ICONS[marks];
	const view = active ? undefined : row.view;
	const press =
		view === undefined || openContext === undefined || row.kind !== "marker"
			? undefined
			: () =>
					openContext(
						{ conversation: conversationKey(row.entry.conversationId), entry: row.entry.id },
						view === "summary" ? "pi.compaction" : "pi.reset",
					);
	// Cancel keyed by its task: a later task in this same marker (keyed by the row before it) gets a Cancel of its own,
	// whose press is never `busy` from the earlier task's call still out.
	return (
		<Marker.Root
			className={styles.marker}
			data-transcript-marker={marks}
			placement={marks === "stopped" ? "start" : "center"}
			active={active}
		>
			<Marker.Label
				render={
					press === undefined || row.kind !== "marker" ? undefined : (
						<button
							type="button"
							className={styles.markerPress}
							data-transcript-view-context={row.entry.id}
							aria-label={t(view === "summary" ? "viewSummaryLabel" : "viewNoteLabel")}
							onClick={press}
						/>
					)
				}
			>
				<Icon />
				{active ? t("compacting") : t(marks)}
				{press === undefined ? null : <ChevronRightIcon className={styles.markerChevron} />}
			</Marker.Label>
			{active ? <CancelCompaction key={row.task} task={row.task} /> : null}
		</Marker.Root>
	);
}

/**
 * Compaction `task`'s Cancel for a reader with Stop on the feed, read only while it runs (a settled marker draws
 * outside a transcript too); none for another reader.
 */
function CancelCompaction({ task }: { readonly task: number }) {
	const stop = useTranscript().feed.can.stop;
	const me = useMe();
	if (stop === undefined || me?.kind !== "person") return null;
	return <CancelButton task={task} stop={stop} person={me.person} />;
}

/**
 * A running compaction's Cancel (Elanor's `Marker.Action`: after the words and a dot, never breathing), cancelling
 * Durable task `task` through the held Stop's `cancelCompaction`, its call naming the held Stop, so the feed stays held
 * while it is out. Cancelled, the focus goes back to the composer at its caret (not on a touch screen) while it was
 * still on Cancel or went with it, never from where the reader moved it meanwhile; a failure is said above the
 * composer's field, as a Stop's, and the focus stays on Cancel.
 */
function CancelButton(props: {
	readonly task: number;
	readonly stop: Access<typeof AgentConversation, "stop">;
	readonly person: PersonId;
}) {
	const { t } = useMessages(messages);
	const { session, conversation } = useTranscript();
	const { task, stop, person } = props;
	const action = useAction(stop);
	const draft = useDraftStore(person, conversationDraft(session, conversation));
	const button = useRef<HTMLButtonElement>(null);
	const press = async () => {
		// Never disabled while out: a focused button disabled loses the focus. A second press is `busy`, dropped.
		const result = await action.run((ctx) => stop.cancelCompaction({ task }, ctx));
		if (result.kind === "failed") draft.failed(result.error);
		if (result.kind !== "done") return;
		const focused = window.document.activeElement;
		// The marker gone with the focus on Cancel leaves it on the body.
		if (focused === null || focused === window.document.body || focused === button.current) draft.returnFocus();
	};
	return (
		<Marker.Action
			ref={button}
			aria-label={t("cancelCompactionLabel")}
			data-transcript-cancel-compaction=""
			onClick={() => void press()}
		>
			{t("cancelCompaction")}
		</Marker.Action>
	);
}
