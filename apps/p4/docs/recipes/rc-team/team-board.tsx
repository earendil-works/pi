// The team's own view (`team.board`): its notebooks (whole, live), a new one by sheet, Invite and the team's
// Settings; on a desktop What is here beside it, on a phone only the Settings button (the viewport's form); the grid's
// columns follow the pane's width (a container query).
import { Button, Stack, Text } from "@earendil-works/elanor-react";
import { NotesKind } from "@earendil-works/p4/v1";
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
import { InviteButton } from "./invite-button.tsx";
import { messages } from "./messages.ts";
import { NewNotebook } from "./new-notebook.tsx";
import styles from "./team-board.module.css";

/** The board: the notebooks linked here or coming down, that the reader is let in on. */
export function TeamBoard({ workspace }: WorkspaceViewProps<undefined>) {
	const notebooks = useThings(workspace, { of: NotesKind });
	const narrow = useNarrowViewport();
	const host = useViewHost();
	const { t } = useMessages(messages);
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
					{[...notebooks.rows].sort(compareNames).map((row) => (
						<Button
							key={row.id}
							data-team-notebook={row.id}
							onClick={() => host.openTarget({ kind: "thing", workspace, thing: row.id })}
						>
							{row.name}
						</Button>
					))}
				</div>
			)}
			{!narrow && <WhatIsHere workspace={workspace} />}
		</Stack>
	);
}
