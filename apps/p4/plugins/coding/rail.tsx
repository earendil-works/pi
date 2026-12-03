// The coding app's rail (ERNDL-1277; target §20): the levels below Coding and their sessions, rendered from what the
// app's frame holds (`rail-tree.tsx`: World rows only, never an agent thing or a transcript, so it never starts a
// worker; nothing held here, so a drawer closed and reopened sends nothing). At the top New project and New session
// where Coding's `makes` offers them, then the Active section (`rail-active.tsx`), then the levels. Each level's row
// navigates to its full path, keeping the app (no `Locate` per click).

import { Button } from "@earendil-works/elanor-react";
import { mayMake, SessionWorkspace } from "@earendil-works/p4/v1";
import { useMessages } from "@earendil-works/p4/v1/web";
import { useState } from "react";
import styles from "./coding.module.css";
import { Project } from "./contract.ts";
import { messages } from "./messages.ts";
import { NewProject } from "./new-project.tsx";
import { NewSession } from "./new-session.tsx";
import { RailActive } from "./rail-active.tsx";
import { RailLevel } from "./rail-level.tsx";
import { useRailTree } from "./rail-tree.tsx";

/** The rail of the app's frame around it. */
export function Rail() {
	const { t } = useMessages(messages);
	const { levels, root, rootIds } = useRailTree();
	const makes = levels.get(root)?.makes;
	const [making, setMaking] = useState<"project" | "session" | undefined>(undefined);
	return (
		<nav aria-label={t("rail")} className={styles.rail} data-coding-rail={root}>
			<div className={styles.railActions}>
				{makes !== undefined && mayMake(makes, Project) ? (
					<Button data-coding-rail-new-project="" hierarchy="secondary" onClick={() => setMaking("project")}>
						{t("newProject")}
					</Button>
				) : null}
				{makes !== undefined && mayMake(makes, SessionWorkspace) ? (
					<Button data-coding-rail-new-session="" hierarchy="secondary" onClick={() => setMaking("session")}>
						{t("newSession")}
					</Button>
				) : null}
			</div>
			<RailActive />
			<RailLevel id={root} ids={rootIds} />
			{making === "project" ? (
				<NewProject coding={root} codingPath={rootIds} onClose={() => setMaking(undefined)} />
			) : null}
			{making === "session" ? (
				<NewSession level={root} levelPath={rootIds} onClose={() => setMaking(undefined)} />
			) : null}
		</nav>
	);
}
