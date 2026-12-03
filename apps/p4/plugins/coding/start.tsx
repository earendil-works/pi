// The coding app's start: the main area when the address ends at Coding with no other focus: "Pick a project or a
// session", New project and New session where Coding's `makes` offers them, the gear, and the first-login ask. Never a
// settings screen. On a phone the rail takes the main area at the start instead (`app-frame.tsx`).

import type { PathRow } from "@earendil-works/p4/v1";
import { SettingsButton, useMessages, useWatch, useWorkspace } from "@earendil-works/p4/v1/web";
import styles from "./coding.module.css";
import { Empty } from "./empty.tsx";
import { FirstLogin } from "./first-login.tsx";
import { MakeButtons } from "./make-buttons.tsx";
import { messages } from "./messages.ts";

/** The start screen of the app rooted at `root` (`path`: Pi down to it). */
export function Start({ root, path }: { readonly root: string; readonly path: readonly PathRow[] }) {
	const { t } = useMessages(messages);
	const held = useWorkspace(root);
	const makes = useWatch(held.kind === "ready" ? held.ref.makes : undefined);
	return (
		<div className={styles.screen} data-coding-start="">
			<FirstLogin workspace={root} />
			<Empty data="pick" text={t("pick")}>
				<MakeButtons coding={root} data="start" ids={path.map((row) => row.id)} makes={makes} />
				<SettingsButton workspace={root} />
			</Empty>
		</div>
	);
}
