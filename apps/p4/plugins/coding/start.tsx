// The coding app's start (ERNDL-1275): the main area when the address ends at the rail's root with no other focus, or
// when "new session" asked for it at a place (`StartOpener`, the piece `~new/<workspace>`), at both widths: the start
// composer with its Where preset to the place (`start-composer.tsx`), the rail's root the top of the places Where
// offers. No title and no gear in the window's title bar: the place is the Where pill already, Pi's Settings the rail
// foot's ⚙, a place's its row's ⋯; on a phone the bar holds only the ☰ opening the rail (`app-frame.tsx`) and the
// chrome's statuses (`ChromeMenu`) at its end.

import type { KindName, WorkspaceId } from "@earendil-works/p4/v1";
import { SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import { useMessages, useNarrowViewport } from "@earendil-works/p4/v1/web";
import { ChromeMenu, PluginsPage, TitleBarItem } from "@earendil-works/p4/v1/web/chrome";
import { createContext, useContext, useMemo } from "react";
import styles from "./coding.module.css";
import { StartComposer } from "./contract.web.ts";
import { MainHeader } from "./main-header.tsx";
import { messages } from "./messages.ts";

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
			<MainHeader data={{ "data-coding-plugins-header": "" }} mark={null} name={t("plugins")} />
			<div className={styles.hosted}>
				<PluginsPage titled="host" />
			</div>
		</div>
	);
}
