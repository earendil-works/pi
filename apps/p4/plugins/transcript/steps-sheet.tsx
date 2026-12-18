// The steps view on a phone: a sheet over the transcript (`useSheet` in `SheetFrame`, a full-screen drawer dragged down
// to close, Back closes it), as p2's activity panel is one there, instead of a tab of the session's area. One owner per
// transcript, outside its rows: a run's line leaving the virtual list keeps its sheet. A wide page opens the steps view
// in the area (`StepsPane`).

import type { SessionId } from "@earendil-works/p4/v1";
import { SheetFrame, useMessages, useNarrowViewport, useSheet } from "@earendil-works/p4/v1/web";
import { createContext, type ReactNode, useCallback, useContext, useState } from "react";
import { StepsPane, type StepsSpot, useSessionSide } from "./contract.web.ts";
import type { ConversationModels } from "./conversation-model.ts";
import { messages } from "./messages.ts";
import styles from "./steps-view.module.css";
import { RunSteps } from "./steps-view.tsx";

/** Opens the steps view at a spot: what a run's line and a call's row press. */
export type OpenSteps = (spot: StepsSpot) => void;

/** The transcript's steps sheet around its rows; none outside a transcript. */
const StepsSheetContext = createContext<OpenSteps | undefined>(undefined);

/** `children` with the steps sheet of the transcript of `session`, drawn while it is open. */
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
	return (
		<StepsSheetContext value={open}>
			{props.children}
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
		</StepsSheetContext>
	);
}

/** The steps sheet's id among its owner's sheets. */
const SHEET = "steps";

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
