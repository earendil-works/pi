// The project screen (ERNDL-1275): the main area for a project: its name, its folder (from its fixed Defaults, the
// nearest defaults when linked right here), New session where its `makes` offers it, and the gear (the project's
// settings screen). Its sessions are in the rail. A project that is gone or archived for the reader is "Not
// available" in place, the address kept.

import { Button, Heading, Text } from "@earendil-works/elanor-react";
import { mayMake, type PathRow, SessionWorkspace, type WorkspaceId } from "@earendil-works/p4/v1";
import { useMessages, useWatch, useWorkspace } from "@earendil-works/p4/v1/web";
import { useState } from "react";
import { useNearestDefaults } from "../sessions/nearest-defaults.ts";
import { RailButton } from "./app-frame.tsx";
import styles from "./coding.module.css";
import { Empty } from "./empty.tsx";
import { FirstLogin } from "./first-login.tsx";
import { messages } from "./messages.ts";
import { NewSession } from "./new-session.tsx";
import { SettingsGear } from "./settings-gear.tsx";

/** Project `project`'s screen (`path`: Pi down to it). */
export function ProjectScreen({ project, path }: { readonly project: WorkspaceId; readonly path: readonly PathRow[] }) {
	const { t } = useMessages(messages);
	const held = useWorkspace(project);
	const ws = held.kind === "ready" ? held.ref : undefined;
	const info = useWatch(ws?.info);
	const makes = useWatch(ws?.makes);
	const { row, defaults } = useNearestDefaults(project);
	const [making, setMaking] = useState(false);
	if (held.kind === "denied") return <Empty data="not-available" text={t("notAvailable")} />;
	const folder = row?.from === null ? defaults?.location?.folder : undefined;
	return (
		<div className={styles.screen} data-coding-project={project}>
			<div className={styles.header}>
				<RailButton />
				<Heading className={styles.title} level={2}>
					{info?.name ?? ""}
				</Heading>
				<SettingsGear name={info?.name} />
			</div>
			<Text data-coding-project-folder="">{folder === undefined ? t("noFolder") : t("folderLine", folder)}</Text>
			{makes !== undefined && mayMake(makes, SessionWorkspace) ? (
				<>
					<FirstLogin workspace={project} />
					<div>
						<Button data-coding-new-session="" onClick={() => setMaking(true)}>
							{t("newSession")}
						</Button>
					</div>
				</>
			) : null}
			{making ? (
				<NewSession level={project} levelPath={path.map((r) => r.workspace)} onClose={() => setMaking(false)} />
			) : null}
		</div>
	);
}
