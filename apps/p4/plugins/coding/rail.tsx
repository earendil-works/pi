// The coding app's rail (ERNDL-1277; target §20): the levels below Coding and their sessions, from World rows only
// (it never holds an agent thing or a transcript, so it never starts a worker). Coding's `children` is held whole and
// live; a level row (a project, or any other workspace below Coding) expands to its own `children` the same way,
// followed only while expanded. Which levels are expanded is page state: a level on the address's path is, unless the
// person folded it; any other once the person opens it. At the top New project and New session where Coding's
// `makes` offers them. Each row navigates to its full path, keeping the app (no `Locate` per click).

import { Button } from "@earendil-works/elanor-react";
import { mayMake, type PathRow, SessionWorkspace } from "@earendil-works/p4/v1";
import { type Target, useMessages, useWatch, useWorkspace } from "@earendil-works/p4/v1/web";
import { useState } from "react";
import styles from "./coding.module.css";
import { Project } from "./contract.ts";
import { messages } from "./messages.ts";
import { NewProject } from "./new-project.tsx";
import { NewSession } from "./new-session.tsx";
import { type Expansion, RailLevel } from "./rail-level.tsx";

/** The rail of the app rooted at `rootPath`'s last row, for the address's `path` and `focus`. */
export function Rail({
	rootPath,
	path,
	focus,
}: {
	readonly rootPath: readonly PathRow[];
	readonly path: readonly PathRow[];
	readonly focus: Target | null;
}) {
	const { t } = useMessages(messages);
	const root = rootPath.at(-1)!.id;
	const held = useWorkspace(root);
	const makes = useWatch(held.kind === "ready" ? held.ref.makes : undefined);
	// The person's own folds and expansions; a level on the path is expanded unless folded.
	const [toggled, setToggled] = useState<ReadonlyMap<string, boolean>>(new Map());
	const [making, setMaking] = useState<"project" | "session" | undefined>(undefined);
	const ids = rootPath.map((row) => row.id);
	const onPath = new Set(path.map((row) => row.id));
	const expansion: Expansion = {
		expanded: (id) => toggled.get(id) ?? onPath.has(id),
		toggle: (id, open) => setToggled((before) => new Map(before).set(id, open)),
		selected: focus?.kind === "workspace" ? focus.workspace : undefined,
	};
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
			<RailLevel expansion={expansion} ids={ids} workspace={held} />
			{making === "project" ? (
				<NewProject coding={root} codingPath={ids} onClose={() => setMaking(undefined)} />
			) : null}
			{making === "session" ? (
				<NewSession level={root} levelPath={ids} onClose={() => setMaking(undefined)} />
			) : null}
		</nav>
	);
}
