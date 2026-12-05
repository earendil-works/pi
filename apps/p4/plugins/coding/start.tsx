// The coding app's start (ERNDL-1275): the main area when the address ends at Coding with no other focus: "Pick a
// project or a session", New project and New session where Coding's `makes` offers them, the gear, and the first-login
// ask. Never a settings screen: the gear opens Coding's (`settings-screen.tsx`). On a phone the rail takes the main
// area at the start instead (`app-frame.tsx`), under Coding's gear (`StartGear`).

import type { PathRow, WorkspaceId } from "@earendil-works/p4/v1";
import { useMessages, useWatch, useWorkspace } from "@earendil-works/p4/v1/web";
import styles from "./coding.module.css";
import { Empty } from "./empty.tsx";
import { FirstLogin } from "./first-login.tsx";
import { MakeButtons } from "./make-buttons.tsx";
import { messages } from "./messages.ts";
import { SettingsGear } from "./settings-gear.tsx";

/** The start screen of the app rooted at `root` (`path`: Pi down to it). */
export function Start({ root, path }: { readonly root: WorkspaceId; readonly path: readonly PathRow[] }) {
	const { t } = useMessages(messages);
	const held = useWorkspace(root);
	const makes = useWatch(held.kind === "ready" ? held.ref.makes : undefined);
	return (
		<div className={styles.screen} data-coding-start="">
			<FirstLogin workspace={root} />
			<Empty data="pick" text={t("pick")}>
				<MakeButtons coding={root} data="start" makes={makes} path={path.map((row) => row.workspace)} />
				<StartGear root={root} />
			</Empty>
		</div>
	);
}

/** Coding's gear: its settings screen (on the start, and above a phone's rail in the start's place). */
export function StartGear({ root }: { readonly root: WorkspaceId }) {
	const held = useWorkspace(root);
	const info = useWatch(held.kind === "ready" ? held.ref.info : undefined);
	return <SettingsGear name={info?.name} />;
}
