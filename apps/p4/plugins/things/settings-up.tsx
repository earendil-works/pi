// The Settings face's one way up (target §18 `Settings`): "‹ <place> Settings" at the face's top, a link to that
// place's Settings face (the page's one link listener: a history step to its arrival address; a link, so a press on it
// inside a pane is that open alone). A thing's face links to the place it is seen from, a workspace's to its parent;
// the root's has none, nor has a place the reader isn't present in. Named from the face's own path (its `Locate`), so it
// holds nothing. One step up, no path: the app's rail and the address stay the map (the app-wide breadcrumb is gone,
// ERNDL-1592).

import { ButtonLink } from "@earendil-works/elanor-react";
import type { PathRow } from "@earendil-works/p4/v1";
import { ChevronLeftIcon, useLinks, useMessages, useNames } from "@earendil-works/p4/v1/web";
import { page } from "./page-messages.ts";
import styles from "./thing-settings.module.css";

/** "‹ <place> Settings" for the place on the face's path at `to` (none: no link), where the reader is present. */
export function SettingsUp({ to }: { readonly to: PathRow | undefined }) {
	const { t } = useMessages(page);
	const names = useNames();
	const links = useLinks();
	if (to?.present !== true) return null;
	return (
		<ButtonLink
			className={styles.up}
			data-things-settings-up={to.workspace}
			density="compact"
			hierarchy="tertiary"
			href={links.href({ kind: "workspace", workspace: to.workspace }, SETTINGS)}
			iconStart={<ChevronLeftIcon />}
		>
			{t("settingsUp", names.place(to.kind, to.name))}
		</ButtonLink>
	);
}

/** The Settings face, as a view host takes it (the plugin's one). */
export const SETTINGS = { kind: "settings" } as const;
