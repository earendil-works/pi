// Things · N (ERNDL-1314; target §20, "The session frame"): the things living in a session, its own agent thing left
// out (`useSessionThings`, read once by the frame), counted on a button (none while it has none: in the header on a
// desktop, the last chip of the area's strip on a phone), listed as its Settings face's Here lists them (`HereRows`) in
// a popover on a desktop and a sheet on a phone. A row's tap opens its thing in the session's area
// (`useSessionSide().open(thing)`, focused) and closes the list, its ⋯ the row's one sheet: the rows open through a
// view host of its own around them; anything else a row opens goes to the page's host. Settings' Here stays the place
// to manage them.

import { Button, Popover } from "@earendil-works/elanor-react";
import { AgentKind, type ManagedRow, type SessionId, type WorkspaceId } from "@earendil-works/p4/v1";
import {
	HereRows,
	RowList,
	SheetFrame,
	useManagedThings,
	useMessages,
	useNarrowViewport,
	usePopup,
	useSessionSide,
	useSheet,
	useViewHost,
	type ViewHost,
	ViewHostProvider,
} from "@earendil-works/p4/v1/web";
import { useMemo } from "react";
import styles from "./coding.module.css";
import { messages } from "./messages.ts";

/** The things living in session `session`, its own agent thing left out (none while they load). */
export function useSessionThings(session: SessionId): readonly ManagedRow[] {
	// A session's id is its workspace's.
	const managed = useManagedThings(session as string as WorkspaceId);
	return managed.kind === "ready" ? here(managed.rows) : NONE;
}

const NONE: readonly ManagedRow[] = [];

/** Things · N of session `session` over its `rows` (`useSessionThings`; see the file's head). */
export function SessionThings({
	session,
	rows,
}: {
	readonly session: SessionId;
	readonly rows: readonly ManagedRow[];
}) {
	const { t } = useMessages(messages);
	// A session's id is its workspace's.
	const workspace = session as string as WorkspaceId;
	const narrow = useNarrowViewport();
	const sheet = useSheet();
	const popup = usePopup();
	const side = useSessionSide();
	const page = useViewHost();
	const host = useMemo<ViewHost>(
		() => ({
			openTarget: (target, face) => {
				if (sheet.isOpen(SHEET)) sheet.close();
				popup.onOpenChange(false);
				if (target.kind === "thing" && face === undefined && side !== undefined) side.open(target.thing);
				else page.openTarget(target, face);
			},
		}),
		[sheet, popup, side, page],
	);
	if (rows.length === 0) return null;
	const label = t("sessionThings", rows.length);
	const list = (
		<ViewHostProvider value={host}>
			<RowList data={{ "data-coding-things-list": "" }}>
				<HereRows rows={rows} tap="open" workspace={workspace} />
			</RowList>
		</ViewHostProvider>
	);
	const inSheet = narrow || sheet.isOpen(SHEET);
	const trigger = (
		<Button
			data-coding-things=""
			density="compact"
			hierarchy="tertiary"
			onClick={inSheet ? () => sheet.open(SHEET) : undefined}
		>
			{label}
		</Button>
	);
	if (inSheet)
		return (
			<>
				{trigger}
				{sheet.isOpen(SHEET) ? (
					<SheetFrame onClose={sheet.close} title={t("sessionThingsTitle")}>
						{list}
					</SheetFrame>
				) : null}
			</>
		);
	return (
		<Popover.Root {...popup}>
			<Popover.Trigger render={trigger} />
			<Popover.Portal>
				<Popover.Positioner align="end" sideOffset={4}>
					<Popover.Popup
						aria-label={t("sessionThingsTitle")}
						className={styles.thingsPopup}
						data-coding-things-popup=""
					>
						{list}
					</Popover.Popup>
				</Popover.Positioner>
			</Popover.Portal>
		</Popover.Root>
	);
}

/** The things living in the session, its own agent thing left out. */
function here(rows: readonly ManagedRow[]): readonly ManagedRow[] {
	return rows.filter((row) => row.from === null && row.kind !== AgentKind.name);
}

/** The list's sheet on a phone. */
const SHEET = "session-things";
