// The Settings face's one way up (target §18 `Settings`): "‹ <place> Settings" at the face's top, a link to that place's
// Settings face (followed through the view host: in the app drawing the page, one history step; a link, so a press on
// it inside a pane is that open alone). A thing's face links to the
// place it is seen from, a workspace's to its parent; the root's has none, nor has a place the reader isn't present
// in. One step up, no path: the app's rail and the address stay the map (the app-wide breadcrumb is gone, ERNDL-1592).

import { ButtonLink } from "@earendil-works/elanor-react";
import type { WorkspaceId } from "@earendil-works/p4/v1";
import { ChevronLeftIcon, useLinks, useMessages, useNames } from "@earendil-works/p4/v1/web";
import { page } from "./page-messages.ts";
import styles from "./thing-settings.module.css";
import { useWorkspaceInfo } from "./workspace-info.ts";

/** "‹ <place> Settings" for workspace `to` (none: no link), once the reader is known present there. */
export function SettingsUp({ to }: { readonly to: WorkspaceId | null | undefined }) {
	const { t } = useMessages(page);
	const names = useNames();
	const links = useLinks();
	const info = useWorkspaceInfo(to);
	if (to === null || to === undefined || info?.present !== true) return null;
	return (
		<ButtonLink
			className={styles.up}
			data-things-settings-up={to}
			density="compact"
			hierarchy="tertiary"
			href={links.href({ kind: "workspace", workspace: to }, SETTINGS)}
			iconStart={<ChevronLeftIcon />}
		>
			{t("settingsUp", names.place(info.kind, info.name))}
		</ButtonLink>
	);
}

/** The Settings face, as a view host takes it (the plugin's one). */
export const SETTINGS = { kind: "settings" } as const;
