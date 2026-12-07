// `WhoIsHere` (target §18), minimal until Share replaces it (ERNDL-1503 step 3): the people with a role in a workspace,
// read only, as `ShareAndTicks` lists the workspace's own (`ShareList`), and for a Share holder (Admin) there the
// Invite button (`Workspace.invite`). Roles are set through `Workspace.setRole`.

import { Button, Stack } from "@earendil-works/elanor-react";
import { type WorkspaceId, withTicks } from "@earendil-works/p4/v1";
import { Invite, useMessages, useWatch, useWorkspace } from "@earendil-works/p4/v1/web";
import { useState } from "react";
import { page } from "./page-messages.ts";
import { ShareAndTicks } from "./share-and-ticks.tsx";

/** The people with a role in `workspace` (see the file's head). */
export function WhoIsHere({ workspace }: { readonly workspace: WorkspaceId }) {
	const { t } = useMessages(page);
	const held = useWorkspace(workspace);
	const ws = held.kind === "ready" ? held.ref : undefined;
	const info = useWatch(ws?.info);
	const share = ws && withTicks(ws, "share");
	const [inviting, setInviting] = useState(false);
	return (
		<Stack
			// Set once the workspace's reference is in: what Invite is offered from.
			data-things-held={info === undefined ? undefined : ""}
			data-things-who-is-here={workspace}
			gap="small"
		>
			{share === undefined ? null : (
				<Stack direction="row" gap="small">
					<Button data-things-invite-open="" hierarchy="secondary" onClick={() => setInviting(true)}>
						{t("invite")}
					</Button>
				</Stack>
			)}
			<ShareAndTicks thing={workspace} workspace={workspace} />
			{share !== undefined && inviting ? <Invite onClose={() => setInviting(false)} workspace={workspace} /> : null}
		</Stack>
	);
}
