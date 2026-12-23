// The terminals' component tests' world: a session in Team working in a folder of This device's home, read by an Editor of
// Team (who may use This device there) or a Viewer (who may only watch), with terminals the owner opened. A test file
// using it names its servers: `// roam-test: server plugins/terminals/test/terminals.server.ts`.

import { type FolderPath, idOf, type SessionId, sessionOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { type MachineAccess, type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import type { ComponentPage, ComponentPageOptions } from "@earendil-works/pi-roam/v1/testing/component";
import { homeFolder } from "../../../test/component-world.node.ts";
import { type Tree, worldPage } from "../../../test/world-page.tsx";
import type { TerminalId } from "../contract.ts";
import type { TerminalPlace } from "../own.ts";
import { openTerminal } from "./terminals-case.node.ts";

/** The world beside its page. */
export type TerminalsPage = {
	readonly page: ComponentPage;
	readonly session: SessionId;
	/** Where the session works, on This device. */
	readonly where: TerminalPlace;
	/** The session's terminals, in their order. */
	readonly terminals: readonly TerminalId[];
};

/** This device, seeded in Pi. */
export async function thisDevice({ pi, things }: Pick<Tree, "pi" | "things">): Promise<MachineId> {
	const places = await things.placesIn(pi);
	// This device's one thing is a machine.
	return places.map((place) => idOf(ThisDevice, place)).find((id) => id !== undefined) as
		| MachineId
		| undefined as MachineId;
}

/** Makes a session in `workspace` working at `where`. */
export async function sessionAt(
	{ place }: Tree,
	workspace: WorkspaceId,
	name: string,
	where: TerminalPlace,
): Promise<SessionId> {
	const location = { kind: "folder", location: where };
	return sessionOf(await place(name, workspace, SessionWorkspace, { location }));
}

/** A page of the world with `count` terminals, the reader's access to This device `access`. */
export async function terminalsPage({
	count = 0,
	access = "use",
	...options
}: Omit<ComponentPageOptions, "address" | "as"> & {
	readonly count?: number;
	readonly access?: Extract<MachineAccess, "use" | "read">;
} = {}): Promise<TerminalsPage> {
	return worldPage({ as: access === "use" ? "editor" : "viewer", builtIns: ["things"], ...options }, async (tree) => {
		const where: TerminalPlace = {
			machine: await thisDevice(tree),
			folder: (await homeFolder("work")) as FolderPath,
		};
		const session = await sessionAt(tree, tree.team, "Session", where);
		const terminals: TerminalId[] = [];
		for (let opened = 0; opened < count; opened++) terminals.push(await openTerminal(tree.pi, session, where));
		return { session, where, terminals };
	});
}
