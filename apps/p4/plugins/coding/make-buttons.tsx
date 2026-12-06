// New project and New session for a Coding workspace, where its `makes` offers them, with their sheets: on the app's
// start screen and at the top of the rail.

import { Button } from "@earendil-works/elanor-react";
import { type Makes, mayMake, SessionWorkspace, type WorkspaceId } from "@earendil-works/p4/v1";
import { useMessages } from "@earendil-works/p4/v1/web";
import { useState } from "react";
import { Project } from "./contract.ts";
import { messages } from "./messages.ts";
import { NewProject } from "./new-project.tsx";
import { NewSession } from "./new-session.tsx";

/** The two buttons for Coding `coding` (`path`: Pi down to it), its `makes` (none while loading), marked `data`. */
export function MakeButtons({
	coding,
	path,
	makes,
	data,
}: {
	readonly coding: WorkspaceId;
	readonly path: readonly WorkspaceId[];
	readonly makes: Makes | undefined;
	readonly data: string;
}) {
	const { t } = useMessages(messages);
	const [making, setMaking] = useState<"project" | "session" | undefined>(undefined);
	return (
		<>
			{makes !== undefined && mayMake(makes, Project) ? (
				<Button data-coding-new-project={data} hierarchy="secondary" onClick={() => setMaking("project")}>
					{t("newProject")}
				</Button>
			) : null}
			{makes !== undefined && mayMake(makes, SessionWorkspace) ? (
				<Button data-coding-new-session={data} hierarchy="secondary" onClick={() => setMaking("session")}>
					{t("newSession")}
				</Button>
			) : null}
			{making === "project" ? (
				<NewProject coding={coding} codingPath={path} onClose={() => setMaking(undefined)} />
			) : null}
			{making === "session" ? (
				<NewSession level={coding} levelPath={path} onClose={() => setMaking(undefined)} />
			) : null}
		</>
	);
}
