// Invite: a member link for whoever holds Manage people here; nothing for anyone else.
import { Button, CopyButton, Stack } from "@earendil-works/elanor-react";
import { type WorkspaceId, withTicks } from "@earendil-works/p4/v1";
import { useAction, useMessages, useWorkspace } from "@earendil-works/p4/v1/web";
import { useState } from "react";
import { messages } from "./messages.ts";

/** The button, then the link to copy (its secret after `#`, the page's origin in front). */
export function InviteButton({ workspace }: { readonly workspace: WorkspaceId }) {
	const held = useWorkspace(workspace);
	const manage = held.kind === "ready" ? withTicks(held.ref, "managePeople") : undefined;
	const [url, setUrl] = useState<string>();
	const action = useAction();
	const { t } = useMessages(messages);
	if (manage === undefined) return null;
	return (
		<Stack direction="row" gap="xSmall">
			<Button
				data-team-invite
				onClick={() =>
					action.run(async (ctx) => {
						const { url: path } = await manage.invite({ role: "member" }, ctx);
						setUrl(`${location.origin}${path}`);
					})
				}
			>
				{t("invite")}
			</Button>
			{url !== undefined && <CopyButton value={url} />}
		</Stack>
	);
}
