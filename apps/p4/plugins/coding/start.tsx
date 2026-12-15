// The coding app's start: the main area at the rail's root with no other focus, or when "new session" asked for it.
// The place is the Where pill already, Pi's Settings the rail foot's ⚙, a place's its row's ⋯.

import type { KindName, WorkspaceId } from "@earendil-works/p4/v1";
import { SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import { PluginsPage } from "@earendil-works/p4/v1/web/chrome";
import { createContext, useContext, useMemo } from "react";
import styles from "./coding.module.css";
import { StartComposer } from "./contract.web.ts";

/** Opens the start screen with its Where preset to a place: "new session" anywhere in the app. */
export const StartOpener = createContext<(place: WorkspaceId) => void>(() => {});

/** The add sheet's `instead` for a session: its pick opens the start screen at the sheet's place, no make form. */
export function useNewSession(): ReadonlyMap<KindName, (place: WorkspaceId) => void> {
	const open = useContext(StartOpener);
	return useMemo(() => new Map([[SessionWorkspace.name, open]]), [open]);
}

/**
 * The start screen, its Where preset to `place`: on a session frame's insets, not a screen's, so its composer stands
 * where a session's does.
 */
export function Start({ place }: { readonly place: WorkspaceId }) {
	return (
		<div className={`${styles.screen} ${styles.startScreen}`} data-coding-start="">
			<div className={`${styles.hosted} ${styles.startPlace}`}>
				<StartComposer place={place} />
			</div>
		</div>
	);
}

/** The owner's Plugins page in the main area, named by its own title. */
export function PluginsScreen() {
	return (
		<div className={styles.screen} data-coding-plugins="">
			<div className={styles.hosted}>
				<PluginsPage />
			</div>
		</div>
	);
}
