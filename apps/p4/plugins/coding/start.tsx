// The coding app's start (ERNDL-1275): the main area when the address ends at the rail's root with no other focus, or
// when "new session" asked for it at a place (`StartOpener`, the piece `~new/<workspace>`), at both widths: the app's
// one header row (on a phone ☰, the place's name with ▾ for the chrome's sheet, its gear, the chrome's menu; on a
// desktop the name and the gear), then the start composer with its Where preset to the place (`start-composer.tsx`),
// the rail's root the top of the places Where offers. The gear opens the place's settings sheet over it.

import { Heading } from "@earendil-works/elanor-react";
import { type KindName, SessionWorkspace, type WorkspaceId } from "@earendil-works/p4/v1";
import { ChromeMenu, PluginsPage, Settings, useMessages, useWatch, useWorkspace } from "@earendil-works/p4/v1/web";
import { createContext, useContext, useMemo } from "react";
import { RailButton } from "./app-frame.tsx";
import styles from "./coding.module.css";
import { messages } from "./messages.ts";
import { SettingsGear } from "./settings-gear.tsx";
import { StartComposer } from "./start-composer.tsx";

/** Opens the start screen with its Where preset to a place: "new session" anywhere in the app. */
export const StartOpener = createContext<(place: WorkspaceId) => void>(() => {});

/** The add sheet's `instead` for a session: its pick opens the start screen at the sheet's place, no make form. */
export function useNewSession(): ReadonlyMap<KindName, (place: WorkspaceId) => void> {
	const open = useContext(StartOpener);
	return useMemo(() => new Map([[SessionWorkspace.name, open]]), [open]);
}

/** The start screen, its Where preset to `place`. */
export function Start({ place }: { readonly place: WorkspaceId }) {
	return (
		<div className={styles.screen} data-coding-start="">
			<PlaceHeader workspace={place} />
			<div className={styles.hosted}>
				<StartComposer place={place} />
			</div>
		</div>
	);
}

/** The owner's Plugins page in the main area, under a header naming it (the page draws no title of its own). */
export function PluginsScreen() {
	const { t } = useMessages(messages);
	return (
		<div className={styles.screen} data-coding-plugins="">
			<div className={styles.header}>
				<RailButton />
				<ChromeMenu>
					<span className={styles.titleLine}>
						<Heading className={styles.title} level={2}>
							{t("plugins")}
						</Heading>
					</span>
				</ChromeMenu>
				<span className={styles.fill} />
				<ChromeMenu />
			</div>
			<div className={styles.hosted}>
				<PluginsPage titled="host" />
			</div>
		</div>
	);
}

/** A place's Settings face in the main area, under the place's header (its gear left out: this is where it leads). */
export function PlaceSettings({ workspace }: { readonly workspace: WorkspaceId }) {
	return (
		<div className={styles.screen} data-coding-place-settings={workspace}>
			<PlaceHeader gear={false} workspace={workspace} />
			<div className={styles.hosted} data-coding-hosted-settings="">
				<Settings target={{ kind: "workspace", workspace }} />
			</div>
		</div>
	);
}

/** A place's header row: ☰, its name (with ▾ for the chrome's sheet on a phone), its gear, the chrome's menu. */
export function PlaceHeader({ workspace, gear = true }: { readonly workspace: WorkspaceId; readonly gear?: boolean }) {
	const held = useWorkspace(workspace);
	const info = useWatch(held.kind === "ready" ? held.ref.info : undefined);
	return (
		<div className={styles.header} data-coding-place-header={workspace}>
			<RailButton />
			<ChromeMenu>
				<span className={styles.titleLine}>
					<Heading className={styles.title} level={2}>
						{info?.name ?? ""}
					</Heading>
				</span>
			</ChromeMenu>
			<span className={styles.fill} />
			{gear ? <SettingsGear name={info?.name} /> : null}
			<ChromeMenu />
		</div>
	);
}
