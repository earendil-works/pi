// The team's own view (`@earendil-works/p4-team.board`): its notebooks (whole, live), a new one by sheet, Invite and
// the team's Settings; on a desktop What is here beside it, on a phone only the Settings button (the viewport's form);
// the grid's columns follow the pane's width (a container query).
import { Button, Stack, Text } from "@earendil-works/elanor-react";
import { NotesKind, type ThingId, type ThingListRow, type ViewId } from "@earendil-works/p4/v1";
import {
	compareNames,
	SettingsButton,
	useMessages,
	useNarrowViewport,
	useThings,
	useViewHost,
	WhatIsHere,
	type WorkspaceViewProps,
} from "@earendil-works/p4/v1/web";
import { memo, useMemo } from "react";
import { InviteButton } from "./invite-button.tsx";
import { messages } from "./messages.ts";
import { NewNotebook } from "./new-notebook.tsx";
import styles from "./team-board.module.css";

/** The notes plugin's notebook view: its id, named here. */
const NOTES_VIEW = "@earendil-works/p4-notes.notes" as ViewId;

/** The board: the notebooks linked here or coming down, that the reader is let in on. */
export function TeamBoard({ workspace }: WorkspaceViewProps<undefined>) {
	const notebooks = useThings(workspace, { kind: NotesKind });
	const narrow = useNarrowViewport();
	const host = useViewHost();
	const { t } = useMessages(messages);
	// Sorted once per list, and one callback for every row: an unchanged row keeps its props and doesn't render.
	const rows = useMemo(() => (notebooks.kind === "ready" ? [...notebooks.rows].sort(compareNames) : []), [notebooks]);
	const open = useMemo(
		() => (thing: ThingId) =>
			host.openTarget({ kind: "thing", workspace, thing }, { kind: "view", view: NOTES_VIEW }),
		[host, workspace],
	);
	return (
		<Stack gap="medium" data-team-board={narrow ? "phone" : "desktop"}>
			<Stack direction="row" gap="small">
				<NewNotebook workspace={workspace} />
				<InviteButton workspace={workspace} />
				{narrow && <SettingsButton workspace={workspace} />}
			</Stack>
			{notebooks.kind === "denied" || notebooks.kind === "failed" ? (
				<Text>{t("denied")}</Text>
			) : notebooks.kind === "loading" ? (
				<Text>{t("loading")}</Text>
			) : (
				<div className={styles.grid}>
					{rows.map((row) => (
						<Notebook key={row.thing} row={row} open={open} />
					))}
				</div>
			)}
			{!narrow && <WhatIsHere workspace={workspace} />}
		</Stack>
	);
}

/** One notebook's button: rendered again only when its row or the callback changes. */
const Notebook = memo(function Notebook({
	row,
	open,
}: {
	readonly row: ThingListRow;
	readonly open: (thing: ThingId) => void;
}) {
	return (
		<Button data-team-notebook={row.thing} onClick={() => open(row.thing)}>
			{row.name}
		</Button>
	);
});
