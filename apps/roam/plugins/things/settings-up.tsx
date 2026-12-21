// The Settings face's one way up (target §18 `Settings`): "‹ <place> Settings", a link to that place's Settings face.
// A link, so a press on it inside a pane is that open alone. Named from the face's own path (its `Locate`), so it holds
// nothing. One step up, no path: the app's rail and the address stay the map. The page's own face opened from an app
// that draws no Settings face of its own (Home: its address's `?from=`) goes back to that app instead: "‹ Home".

import { ButtonLink } from "@earendil-works/elanor-react";
import type { PathRow, ViewId } from "@earendil-works/pi-roam/v1";
import {
	Apps,
	ChevronLeftIcon,
	homePath,
	type SettingsTarget,
	useLinkHref,
	useLinks,
	useMessages,
	useMessageText,
	useNames,
	useRegistry,
} from "@earendil-works/pi-roam/v1/web";
import { targetKey, useRoute } from "@earendil-works/pi-roam/v1/web/kit";
import { page } from "./page-messages.ts";
import styles from "./thing-settings.module.css";

/**
 * "‹ <place> Settings" for the place on the face's path at `to` (none: no link), where the reader is present; on the
 * page's own face of `target` opened from an app with no Settings face of its own, "‹ <app>" back to it instead.
 */
export function SettingsUp({ target, to }: { readonly target: SettingsTarget; readonly to: PathRow | undefined }) {
	const { t } = useMessages(page);
	const names = useNames();
	const links = useLinks();
	const back = useBackTo(target);
	if (back !== undefined) return back;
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

/** "‹ <app>" back to the app the page's Settings face of `target` was opened from (see the file's head), if any. */
function useBackTo(target: SettingsTarget) {
	const route = useRoute();
	const apps = useRegistry(Apps);
	const href = useLinkHref();
	const text = useMessageText();
	const from: ViewId | undefined =
		route.kind === "target" && route.face.kind === "settings" && targetKey(route.target) === targetKey(target)
			? route.face.from
			: undefined;
	const app = from === undefined ? undefined : apps?.byId.get(from)?.value;
	if (app === undefined) return undefined;
	return (
		<ButtonLink
			className={styles.up}
			data-things-settings-back={app.id}
			density="compact"
			hierarchy="tertiary"
			href={href(homePath([], app.id))}
			iconStart={<ChevronLeftIcon />}
		>
			{text(app.title)}
		</ButtonLink>
	);
}

/** The Settings face, as a view host takes it (the plugin's one). */
export const SETTINGS = { kind: "settings" } as const;
