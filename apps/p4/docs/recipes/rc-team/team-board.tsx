// The team's own view (`acme.team.board`): its notebooks (whole, live), each a link to it (in the app drawing the
// board, if any), a new one by sheet, Invite and the team's Settings (a move through the view host: the face of the
// place, Back returns); the grid's columns follow the pane's width (a container query).
import { ButtonLink, IconButton, Stack, Text } from "@earendil-works/elanor-react";
import { compareNames, type ThingListRow } from "@earendil-works/p4/v1";
import { NotesKind } from "@earendil-works/p4/v1/notes";
import {
	ErrorLine,
	NotAvailable,
	SettingsIcon,
	useLinks,
	useMessages,
	useNarrowViewport,
	useThings,
	type WorkspaceViewProps,
} from "@earendil-works/p4/v1/web";
import { memo, useMemo } from "react";
import { InviteButton } from "./invite-button.tsx";
import { messages } from "./messages.ts";
import { NewNotebook } from "./new-notebook.tsx";
import styles from "./team-board.module.css";

/** The board: the notebooks linked here or coming down, that the reader is let in on. */
export function TeamBoard({ workspace }: WorkspaceViewProps) {
	const notebooks = useThings(workspace, { kind: NotesKind });
	const narrow = useNarrowViewport();
	const links = useLinks();
	const { t } = useMessages(messages);
	// Sorted once per list: an unchanged row keeps its props (its row and its address, a string) and doesn't render.
	const rows = useMemo(() => (notebooks.kind === "ready" ? [...notebooks.rows].sort(compareNames) : []), [notebooks]);
	return (
		<Stack gap="medium" data-team-board={narrow ? "phone" : "desktop"}>
			<Stack direction="row" gap="small">
				<NewNotebook workspace={workspace} />
				<InviteButton workspace={workspace} />
				<IconButton
					aria-label={t("settings")}
					data-team-settings=""
					onClick={() => links.open({ kind: "workspace", workspace }, { kind: "settings" })}
				>
					<SettingsIcon />
				</IconButton>
			</Stack>
			{notebooks.kind === "unavailable" ? (
				notebooks.why === undefined ? (
					<NotAvailable />
				) : (
					<Text>{notebooks.why}</Text>
				)
			) : notebooks.kind === "failed" ? (
				<ErrorLine text={notebooks.error} />
			) : notebooks.kind === "loading" ? (
				<Text>{t("loading")}</Text>
			) : (
				<div className={styles.grid}>
					{rows.map((row) => (
						<Notebook
							key={row.thing}
							row={row}
							href={links.href({ kind: "thing", workspace, thing: row.thing })}
						/>
					))}
				</div>
			)}
		</Stack>
	);
}

/** One notebook's link: rendered again only when its row or its address changes. */
const Notebook = memo(function Notebook({ row, href }: { readonly row: ThingListRow; readonly href: string }) {
	return (
		<ButtonLink data-team-notebook={row.thing} href={href}>
			{row.name}
		</ButtonLink>
	);
});
