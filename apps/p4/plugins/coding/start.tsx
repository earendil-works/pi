// The coding app's start (ERNDL-1275): the main area when the address ends at the rail's root with no other focus, or
// when "new session" asked for it at a place (`StartOpener`, the piece `~new/<workspace>`), at both widths: the start
// composer with its Where preset to the place (`start-composer.tsx`), the rail's root the top of the places Where
// offers. No title and no gear in the window's title bar: the place is the Where pill already, Pi's Settings the rail
// foot's ⚙, a place's its row's ⋯; on a phone the bar holds only the ☰ opening the rail (`app-frame.tsx`) and the
// chrome's statuses (`ChromeMenu`) at its end.

import type { KindName, WorkspaceId } from "@earendil-works/p4/v1";
import { SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import {
	Settings,
	useMessages,
	useNames,
	useNarrowViewport,
	useWorkspace,
	WorkspaceTitle,
} from "@earendil-works/p4/v1/web";
import { ChromeMenu, PluginsPage, TitleBarItem } from "@earendil-works/p4/v1/web/chrome";
import { createContext, useContext, useMemo } from "react";
import styles from "./coding.module.css";
import { StartComposer } from "./contract.web.ts";
import { MainHeader } from "./main-header.tsx";
import { messages } from "./messages.ts";
import { CODING_MANAGE, SettingsRoute } from "./settings-route.tsx";

/** Opens the start screen with its Where preset to a place: "new session" anywhere in the app. */
export const StartOpener = createContext<(place: WorkspaceId) => void>(() => {});

/** The add sheet's `instead` for a session: its pick opens the start screen at the sheet's place, no make form. */
export function useNewSession(): ReadonlyMap<KindName, (place: WorkspaceId) => void> {
	const open = useContext(StartOpener);
	return useMemo(() => new Map([[SessionWorkspace.name, open]]), [open]);
}

/** The start screen, its Where preset to `place`. */
export function Start({ place }: { readonly place: WorkspaceId }) {
	const narrow = useNarrowViewport();
	return (
		<div className={styles.screen} data-coding-start="">
			{narrow ? (
				<TitleBarItem slot="trailing">
					<ChromeMenu />
				</TitleBarItem>
			) : null}
			<div className={styles.hosted}>
				<StartComposer place={place} />
			</div>
		</div>
	);
}

/** The owner's Plugins page in the main area, under a header naming it (`MainHeader`; the page draws no title). */
export function PluginsScreen() {
	const { t } = useMessages(messages);
	return (
		<div className={styles.screen} data-coding-plugins="">
			<MainHeader data={{ "data-coding-plugins-header": "" }} gear="none" mark={null} name={t("plugins")} />
			<div className={styles.hosted}>
				<PluginsPage titled="host" />
			</div>
		</div>
	);
}

/**
 * A place's Settings face in the main area, under the place's header, which names it (its gear shown pressed: this is
 * where it leads).
 */
export function PlaceSettings({ workspace }: { readonly workspace: WorkspaceId }) {
	return (
		<div className={styles.screen} data-coding-place-settings={workspace}>
			<PlaceHeader workspace={workspace} />
			<div className={styles.hosted} data-coding-hosted-settings="">
				<Settings manage={CODING_MANAGE} target={{ kind: "workspace", workspace }} titled="host" />
			</div>
		</div>
	);
}

/** What a place's header reads of it. */
const INFO = ["info"] as const;

/** A place's header row (`MainHeader`): its name (renamed in place while its Settings show) and its gear. */
export function PlaceHeader({ workspace }: { readonly workspace: WorkspaceId }) {
	const held = useWorkspace(workspace, INFO);
	const info = held.kind === "ready" ? held.held.data.info : undefined;
	const settings = useContext(SettingsRoute).shown;
	const names = useNames();
	return (
		<MainHeader
			data={{ "data-coding-place-header": workspace }}
			gear="toggle"
			mark={null}
			name={info === undefined ? undefined : names.place(info.kind, info.name)}
			title={settings ? <WorkspaceTitle workspace={workspace} /> : undefined}
		/>
	);
}
