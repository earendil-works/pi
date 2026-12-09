// The proof's team of 50, as the benches plant it (bench/lists.ts, bench/admin.ts): Coding right below Pi with 10
// projects of 20 sessions each, and 50 teammates put into the first three projects. Written through the things
// store as server code.

import type { Context, KindName, Reference, WorkspaceId } from "@earendil-works/p4/v1";
import type { ThingsStore } from "../../plugins/things/contract.server.ts";
import type { Source } from "../../plugins/things/contract.ts";
import { Plain } from "../../plugins/things/workspace.ts";

/** The team's workspaces: Coding, its projects in order, and each project's sessions in order, flat. */
export type Team = {
	readonly coding: WorkspaceId;
	readonly projects: readonly WorkspaceId[];
	readonly sessions: readonly WorkspaceId[];
};

/** Plants the team of 50 below `pi`, its sessions of workspace kind `sessionKind`, written by `by`. */
export async function plantTeam(
	store: Reference<typeof ThingsStore>,
	pi: WorkspaceId,
	options: { readonly sessionKind: KindName; readonly by: Source },
	context: Context,
): Promise<Team> {
	const { sessionKind, by } = options;
	const make = (parent: WorkspaceId, name: string, kind = Plain.name) =>
		store.makeWorkspace({ kind, workspace: parent, name, input: {}, by }, context);
	const coding = await make(pi, "Coding");
	const projects: WorkspaceId[] = [];
	const sessions: WorkspaceId[] = [];
	for (let i = 0; i < 10; i++) {
		const project = await make(coding, `project ${i}`);
		projects.push(project);
		for (let j = 0; j < 20; j++) sessions.push(await make(project, `s${i}-${j}`, sessionKind));
	}
	for (let i = 0; i < 50; i++) {
		const person = await store.createPerson({ name: `Teammate ${i}`, madeBy: by }, context);
		for (const project of projects.slice(0, 3))
			await store.setRole(
				{ workspace: project, party: { kind: "person", person }, role: "editor", source: by, by: by },
				context,
			);
	}
	return { coding, projects, sessions };
}
