// The team's own view (`acme.team.board`): its notebooks (whole, live), a new one by sheet, Invite and the team's
// Settings (through the view host: the face of the place, Back returns); the grid's columns follow the pane's width
// (a container query).
import { Button, IconButton, Stack, Text } from "@earendil-works/elanor-react";
import { compareNames, type ThingId, type ThingListRow } from "@earendil-works/p4/v1";
import { NotesKind, NotesView } from "@earendil-works/p4/v1/notes";
import {
	SettingsIcon,
	useMessages,
	useNarrowViewport,
	useThings,
	useViewHost,
	type WorkspaceViewProps,
} from "@earendil-works/p4/v1/web";
import { memo, useMemo } from "react";
import { InviteButton } from "./invite-button.tsx";
import { messages } from "./messages.ts";
import { NewNotebook } from "./new-notebook.tsx";
import styles from "./team-board.module.css";

/** The board: the notebooks linked here or coming down, that the reader is let in on. */
export function TeamBoard({ workspace }: WorkspaceViewProps<undefined>) {
	const notebooks = useThings(workspace, { kind: NotesKind });
	const narrow = useNarrowViewport();
	const host = useViewHost();
	const { t } = useMessages(messages);
	// Sorted once per list, and one callback for every row: an unchanged row keeps its props and doesn't render.
	const rows = useMemo(() => (notebooks.kind === "ready" ? [...notebooks.rows].sort(compareNames) : []), [notebooks]);
	const open = useMemo(
		() => (thing: ThingId) => host.openTarget({ kind: "thing", workspace, thing }, { kind: "view", view: NotesView }),
		[host, workspace],
	);
	return (
		<Stack gap="medium" data-team-board={narrow ? "phone" : "desktop"}>
			<Stack direction="row" gap="small">
				<NewNotebook workspace={workspace} />
				<InviteButton workspace={workspace} />
				<IconButton
					aria-label={t("settings")}
					data-team-settings=""
					onClick={() => host.openTarget({ kind: "workspace", workspace }, { kind: "settings" })}
				>
					<SettingsIcon />
				</IconButton>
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
