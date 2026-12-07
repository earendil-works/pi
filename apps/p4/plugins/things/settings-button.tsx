// `SettingsButton` (target §18): a gear that opens that workspace's Settings through the nearest view host
// (`useViewHost().openTarget(target, { kind: "settings" })`): the page navigates to the workspace's Settings face at
// its full path (`/w/<pi>/…/<ws>/settings`), Super Admin opens or focuses its tab on Settings, and on the host's own
// target that is the face switch. Back returns.

import { IconButton } from "@earendil-works/elanor-react";
import type { WorkspaceId } from "@earendil-works/p4/v1";
import { SettingsIcon, useMessages, useViewHost, useWatch } from "@earendil-works/p4/v1/web";
import { page } from "./page-messages.ts";
import { useWorkspace } from "./thing-page.ts";

/** The gear of `workspace`'s Settings. */
export function SettingsButton({ workspace }: { readonly workspace: WorkspaceId }) {
	const { t } = useMessages(page);
	const host = useViewHost();
	const held = useWorkspace(workspace);
	const name = useWatch(held.kind === "ready" ? held.ref.info : undefined)?.name;
	return (
		<IconButton
			aria-label={name === undefined ? t("settings") : t("settingsOf", name)}
			data-things-settings-button={workspace}
			onClick={() => host.openTarget({ kind: "workspace", workspace }, SETTINGS)}
		>
			<SettingsIcon />
		</IconButton>
	);
}

/** The Settings face, as a view host takes it. */
const SETTINGS = { kind: "settings" } as const;
