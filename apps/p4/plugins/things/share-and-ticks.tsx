// `ShareAndTicks` (target §11, §18), minimal until Share replaces it (ERNDL-1503 step 3): the parties with a role at a
// workspace, or on a thing there (the workspace's own list when `thing` is it), from `usePeople` (`ShareList`): one row
// per party, its name, its role and where the deciding row sits; an owner marked. Read only: roles are set through
// `Workspace.setRole` (Share builds the role menu, Why?, the picker and invite links).

import { Stack, Text } from "@earendil-works/elanor-react";
import type { ThingId, ThingOrWorkspaceId, WorkspaceId } from "@earendil-works/p4/v1";
import { compareNames, useMessages, usePeople } from "@earendil-works/p4/v1/web";
import { FromLabel } from "./from-label.tsx";
import { page } from "./page-messages.ts";
import { usePartyLabel } from "./party-label.ts";

/** The share list of `thing` (the workspace itself when it is `workspace`) in `workspace`, read only. */
export function ShareAndTicks({
	workspace,
	thing,
}: {
	readonly workspace: WorkspaceId;
	readonly thing: ThingOrWorkspaceId;
}) {
	const { t } = useMessages(page);
	const label = usePartyLabel();
	// A workspace's own list names no thing: its id is the workspace's.
	const on = thing === workspace ? {} : { thing: thing as ThingId };
	const people = usePeople(workspace, on);
	if (people.kind !== "ready") return null;
	return (
		<Stack data-things-share={thing} gap="xSmall">
			{[...people.rows].sort(compareNames).map((row) => (
				<Stack data-things-share-row={row.partyKey} direction="row" gap="small" key={row.partyKey}>
					<Text>{label(row.party, row.name)}</Text>
					<Text>{t(ROLE_LABEL[row.role])}</Text>
					{row.owner ? <Text data-things-share-owner="">{t("owner")}</Text> : null}
					{row.from === null ? null : <FromLabel from={row.from} />}
				</Stack>
			))}
		</Stack>
	);
}

/** The page's word for each rung. */
const ROLE_LABEL = {
	viewer: "roleViewer",
	participant: "roleParticipant",
	editor: "roleEditor",
	admin: "roleAdmin",
} as const;
