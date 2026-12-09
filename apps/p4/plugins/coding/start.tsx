// The coding app's start (ERNDL-1275): the main area when the address ends at the rail's root with no other focus:
// "Pick a project or a session", "+ New" (what it makes opening in the app), the gear, and the first-login ask. The
// gear opens the root's settings sheet over it. On a phone the rail takes the main area at the start instead
// (`app-frame.tsx`), under the root's gear (`StartGear`).

import type { WorkspaceId } from "@earendil-works/p4/v1";
import { FirstLogin, NewButton, useMessages, useWatch, useWorkspace } from "@earendil-works/p4/v1/web";
import styles from "./coding.module.css";
import { Empty } from "./empty.tsx";
import { messages } from "./messages.ts";
import { SettingsGear } from "./settings-gear.tsx";

/** The start screen of the app rooted at `root`. */
export function Start({ root }: { readonly root: WorkspaceId }) {
	const { t } = useMessages(messages);
	return (
		<div className={styles.screen} data-coding-start="">
			<FirstLogin workspace={root} />
			<Empty data="pick" text={t("pick")}>
				<NewButton opens workspace={root} />
				<StartGear root={root} />
			</Empty>
		</div>
	);
}

/** The root's gear: its settings sheet (on the start, and above a phone's rail in the start's place). */
export function StartGear({ root }: { readonly root: WorkspaceId }) {
	const held = useWorkspace(root);
	const info = useWatch(held.kind === "ready" ? held.ref.info : undefined);
	return <SettingsGear name={info?.name} />;
}
