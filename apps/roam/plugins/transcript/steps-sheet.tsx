// The steps view and a context marker's summary or note on a phone: each a sheet over the transcript (`useSheet` in `SheetFrame`, a full-screen drawer dragged down
// to close, Back closes it), as p2's activity panel is one there, instead of a tab of the session's area. One owner per
// transcript, outside its rows: a run's line leaving the list keeps its sheet. A wide page opens the steps view
// in the area (`StepsPane`, `SummaryPane`, `NotePane`).

import type { SessionId } from "@earendil-works/pi-roam/v1";
import { SheetFrame, useMessages, useNarrowViewport, useSheet } from "@earendil-works/pi-roam/v1/web";
import { createContext, type ReactNode, useCallback, useContext, useState } from "react";
import { type ContextSpot, NotePane, SummaryPane } from "./context-route.ts";
import contextStyles from "./context-view.module.css";
import { type ContextKind, ContextNote, InSheet } from "./context-view.tsx";
import { StepsPane, type StepsSpot, useSessionSide } from "./contract.web.ts";
import type { ConversationModels } from "./conversation-model.ts";
import { messages } from "./messages.ts";
import styles from "./steps-view.module.css";
import { RunSteps } from "./steps-view.tsx";

/** Opens the steps view at a spot: what a run's line and a call's row press. */
export type OpenSteps = (spot: StepsSpot) => void;

/** Opens a context marker's committed text: its entry and which kind it is. */
export type OpenContext = (spot: ContextSpot, kind: ContextKind) => void;

/** The transcript's steps sheet around its rows; none outside a transcript. */
const StepsSheetContext = createContext<OpenSteps | undefined>(undefined);
/** The transcript's context sheet around its rows; none outside a transcript. */
const ContextSheetContext = createContext<OpenContext | undefined>(undefined);

/** `children` with the steps and context sheets of the transcript of `session`, each drawn while it is open. */
export function StepsSheet(props: {
	readonly session: SessionId;
	readonly models: ConversationModels;
	readonly children: ReactNode;
}) {
	const { t } = useMessages(messages);
	const sheet = useSheet();
	const [spot, setSpot] = useState<StepsSpot>();
	const open = useCallback<OpenSteps>(
		(next) => {
			// A press while it is open (none: it covers the page) shows the new spot in it.
			setSpot(next);
			sheet.open(SHEET, { ended: () => setSpot(undefined) });
		},
		[sheet],
	);
	const [context, setContext] = useState<{ readonly spot: ContextSpot; readonly kind: ContextKind }>();
	const openContext = useCallback<OpenContext>(
		(spot, kind) => {
			setContext({ spot, kind });
			sheet.open(CONTEXT_SHEET, { ended: () => setContext(undefined) });
		},
		[sheet],
	);
	return (
		<StepsSheetContext value={open}>
			<ContextSheetContext value={openContext}>{props.children}</ContextSheetContext>
			{spot !== undefined && sheet.isOpen(SHEET) ? (
				<SheetFrame title={t("stepsTitle")} onClose={sheet.close}>
					<div className={styles.inSheet}>
						<RunSteps
							key={`${spot.conversation}/${spot.run}`}
							session={props.session}
							spot={spot}
							models={props.models}
						/>
					</div>
				</SheetFrame>
			) : null}
			{context !== undefined && sheet.isOpen(CONTEXT_SHEET) ? (
				<SheetFrame
					title={t(context.kind === "pi.compaction" ? "compactionSummary" : "handoffNote")}
					onClose={sheet.close}
				>
					<div className={contextStyles.inSheet} data-transcript-context-sheet="">
						<InSheet value={true}>
							<ContextNote
								key={`${context.kind}/${context.spot.conversation}/${context.spot.entry}`}
								session={props.session}
								spot={context.spot}
								kind={context.kind}
								models={props.models}
							/>
						</InSheet>
					</div>
				</SheetFrame>
			) : null}
		</StepsSheetContext>
	);
}

/** The steps sheet's id among its owner's sheets. */
const SHEET = "steps";
/** The context sheet's id among its owner's sheets. */
const CONTEXT_SHEET = "context";

/**
 * How a press shows steps: in the transcript's sheet on a phone, else in the session's area; `undefined` where neither
 * is (a wide page showing a session without an area), so the caller offers no press.
 */
export function useOpenSteps(): OpenSteps | undefined {
	const narrow = useNarrowViewport();
	const sheet = useContext(StepsSheetContext);
	const side = useSessionSide();
	if (narrow && sheet !== undefined) return sheet;
	return side === undefined ? undefined : (spot) => side.open(StepsPane, spot);
}

/**
 * How a context marker's press shows its committed text, as a run's line shows its steps: in the transcript's sheet on a
 * phone, else in its own tab of the session's area; `undefined` where neither is, so the marker offers no press.
 */
export function useOpenContext(): OpenContext | undefined {
	const narrow = useNarrowViewport();
	const sheet = useContext(ContextSheetContext);
	const side = useSessionSide();
	if (narrow && sheet !== undefined) return sheet;
	return side === undefined
		? undefined
		: (spot, kind) => side.open(kind === "pi.compaction" ? SummaryPane : NotePane, spot);
}
