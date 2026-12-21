// The team's own view (`acme.team.board`): its documents (whole, live), each a link to it (in the app drawing the
// board, if any), a new one by sheet, Invite and the team's Settings (a move through the view host: the face of the
// place, Back returns); the grid's columns follow the pane's width (a container query).
import { ButtonLink, IconButton, Stack, Text } from "@earendil-works/elanor-react";
import { compareNames, type ThingListRow } from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import {
	ErrorLine,
	SettingsIcon,
	useLinks,
	useMessages,
	useNarrowViewport,
	useThings,
	type WorkspaceViewProps,
} from "@earendil-works/pi-roam/v1/web";
import { memo, useMemo } from "react";
import { InviteButton } from "./invite-button.tsx";
import { messages } from "./messages.ts";
import { NewDocument } from "./new-document.tsx";
import styles from "./team-board.module.css";
import { Unavailable } from "./unavailable.tsx";

/** The board: the documents linked here or coming down, that the reader is let in on. */
export function TeamBoard({ workspace }: WorkspaceViewProps) {
	const documents = useThings(workspace, { kind: DocumentKind });
	const narrow = useNarrowViewport();
	const links = useLinks();
	const { t } = useMessages(messages);
	// Sorted once per list: an unchanged row keeps its props (its row and its address, a string) and doesn't render.
	const rows = useMemo(() => (documents.kind === "ready" ? [...documents.rows].sort(compareNames) : []), [documents]);
	return (
		<Stack gap="medium" data-team-board={narrow ? "phone" : "desktop"}>
			<Stack direction="row" gap="small">
				<NewDocument workspace={workspace} />
				<InviteButton workspace={workspace} />
				<IconButton
					aria-label={t("settings")}
					data-team-settings=""
					onClick={() => links.open({ kind: "workspace", workspace }, { kind: "settings" })}
				>
					<SettingsIcon />
				</IconButton>
			</Stack>
			{documents.kind === "unavailable" ? (
				<Unavailable why={documents.why} />
			) : documents.kind === "failed" ? (
				<ErrorLine text={documents.error} />
			) : documents.kind === "loading" ? (
				<Text>{t("loading")}</Text>
			) : (
				<div className={styles.grid}>
					{rows.map((row) => (
						<DocumentLink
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

/** One document's link: rendered again only when its row or its address changes. */
const DocumentLink = memo(function DocumentLink({ row, href }: { readonly row: ThingListRow; readonly href: string }) {
	return (
		<ButtonLink data-team-document={row.thing} href={href}>
			{row.name}
		</ButtonLink>
	);
});
