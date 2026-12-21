// Invite: an Editor link for whoever holds Share here (Admins); nothing for anyone else. One link per press, none while
// one is being made; a refusal says why.
import { Button, CopyButton, Stack } from "@earendil-works/elanor-react";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ErrorLine, useAction, useMessages, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import { messages } from "./messages.ts";

/** The button, then the link to copy (its secret after `#`, the page's origin in front); nothing without Share. */
export function InviteButton({ workspace }: { readonly workspace: WorkspaceId }) {
	const hold = useWorkspace(workspace, NO_READ);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const share = held?.can.share; // undefined without Share
	const [url, setUrl] = useState<string>();
	const action = useAction(held);
	const { t } = useMessages(messages);
	if (share === undefined) return null;
	const invite = async () => {
		const made = await action.run((ctx) => share.invite({ role: "editor" }, ctx));
		if (made.kind === "done") setUrl(`${location.origin}${made.value.url}`);
	};
	return (
		<Stack gap="xSmall">
			<Stack direction="row" gap="xSmall">
				<Button data-team-invite pending={action.pending} onClick={invite}>
					{t("invite")}
				</Button>
				{url !== undefined && <CopyButton value={url} />}
			</Stack>
			<ErrorLine text={action.error} />
		</Stack>
	);
}

/** Reads nothing of the workspace: Share is a grant, in `held.can`. */
const NO_READ = [] as const;
