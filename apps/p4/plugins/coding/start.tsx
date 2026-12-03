// The coding app's start (ERNDL-1275): the main area when the address ends at Coding with no other focus: "Pick a
// project or a session", New project and New session where Coding's `makes` offers them, the gear, and the first-login
// ask. Never a settings screen. On a phone the rail takes the main area at the start instead (`app-frame.tsx`).

import { Button } from "@earendil-works/elanor-react";
import { mayMake, type PathRow, SessionWorkspace } from "@earendil-works/p4/v1";
import { SettingsButton, useMessages, useWatch, useWorkspace } from "@earendil-works/p4/v1/web";
import { useState } from "react";
import styles from "./coding.module.css";
import { Project } from "./contract.ts";
import { Empty } from "./empty.tsx";
import { FirstLogin } from "./first-login.tsx";
import { messages } from "./messages.ts";
import { NewProject } from "./new-project.tsx";
import { NewSession } from "./new-session.tsx";

/** The start screen of the app rooted at `root` (`path`: Pi down to it). */
export function Start({ root, path }: { readonly root: string; readonly path: readonly PathRow[] }) {
	const { t } = useMessages(messages);
	const held = useWorkspace(root);
	const makes = useWatch(held.kind === "ready" ? held.ref.makes : undefined);
	const [making, setMaking] = useState<"project" | "session" | undefined>(undefined);
	const ids = path.map((row) => row.id);
	return (
		<div className={styles.screen} data-coding-start="">
			<FirstLogin workspace={root} />
			<Empty data="pick" text={t("pick")}>
				{makes !== undefined && mayMake(makes, Project) ? (
					<Button data-coding-new-project="" hierarchy="secondary" onClick={() => setMaking("project")}>
						{t("newProject")}
					</Button>
				) : null}
				{makes !== undefined && mayMake(makes, SessionWorkspace) ? (
					<Button data-coding-new-session="" onClick={() => setMaking("session")}>
						{t("newSession")}
					</Button>
				) : null}
				<SettingsButton workspace={root} />
			</Empty>
			{making === "project" ? (
				<NewProject coding={root} codingPath={ids} onClose={() => setMaking(undefined)} />
			) : null}
			{making === "session" ? (
				<NewSession level={root} levelPath={ids} onClose={() => setMaking(undefined)} />
			) : null}
		</div>
	);
}
