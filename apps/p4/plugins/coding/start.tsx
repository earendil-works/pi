// The coding app's start (ERNDL-1275): the main area when the address ends at the rail's root with no other focus, at
// both widths: the app's one header row (on a phone ☰, the root's name with ▾ for the chrome's sheet, its gear, the
// chrome's menu; on a desktop the name and the gear), then the start composer at the root (`start-composer.tsx`). The
// gear opens the root's settings sheet over it.

import { Heading } from "@earendil-works/elanor-react";
import type { WorkspaceId } from "@earendil-works/p4/v1";
import { ChromeMenu, useWatch, useWorkspace } from "@earendil-works/p4/v1/web";
import { RailButton } from "./app-frame.tsx";
import styles from "./coding.module.css";
import { SettingsGear } from "./settings-gear.tsx";
import { StartComposer } from "./start-composer.tsx";

/** The start screen of the app rooted at `root`. */
export function Start({ root }: { readonly root: WorkspaceId }) {
	return (
		<div className={styles.screen} data-coding-start="">
			<PlaceHeader workspace={root} />
			<div className={styles.hosted}>
				<StartComposer place={root} />
			</div>
		</div>
	);
}

/** A place's header row: ☰, its name (with ▾ for the chrome's sheet on a phone), its gear, the chrome's menu. */
export function PlaceHeader({ workspace }: { readonly workspace: WorkspaceId }) {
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
			<SettingsGear name={info?.name} />
			<ChromeMenu />
		</div>
	);
}
