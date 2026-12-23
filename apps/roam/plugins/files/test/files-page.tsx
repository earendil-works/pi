// The files plugin's component tests' world: a session "Deploy fix" in Team whose agents work in the folder `w` of This
// device's home, over the files a case has there (`machineTree`), read by an Editor of Team (who may use This device
// there) or a Viewer (who may read the place's folders alone).

import {
	defineFacet,
	type FolderPath,
	idOf,
	type SessionId,
	sessionOf,
	Translations,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import type { ComponentPage, ComponentPageOptions } from "@earendil-works/pi-roam/v1/testing/component";
import { ownerCalls } from "../../../test/owner-calls.node.ts";
import { type Tree, worldPage } from "../../../test/world-page.tsx";
import { messages } from "../messages.ts";
import { machineTree, type Node } from "./files-case.node.ts";

/** A file reading `text`, a folder, and a link to `to`, a path below the home folder. */
export const file = (text = ""): Node => ({ kind: "file", text });
export const folder: Node = { kind: "folder" };
export const link = (to: string): Node => ({ kind: "link", to });

/** The files each case has unless it says others: the session's folder `w`, and a file beside it. */
export const TREE: Readonly<Record<string, Node>> = {
	"w/a.txt": file("first line"),
	"w/src/app.ts": file("export const app = 1;"),
	"notes.txt": file("private"),
};

/** The main conversation of a session. */
export const MAIN = ids.conversation("1");

/**
 * The files plugin's words alone, as its page facet: a component of the plugin's drawn without the plugin's whole page
 * facet, whose parts other plugins' registries take.
 */
export const FILES_WORDS = {
	name: "files",
	facet: defineFacet((_host, self) => {
		self.contribute(Translations, messages.translations);
	}),
};

/** The world beside its page. */
export type FilesPage = {
	readonly page: ComponentPage;
	readonly machine: MachineId;
	/** This device's home folder. */
	readonly home: string;
	/** The session's folder there. */
	readonly dir: string;
	readonly session: SessionId;
};

/** This device, seeded in Pi. */
export async function thisDevice({ pi, things }: Pick<Tree, "pi" | "things">): Promise<MachineId> {
	const places = await things.placesIn(pi);
	// This device's one thing is a machine.
	return places.map((place) => idOf(ThisDevice, place)).find((id) => id !== undefined)!;
}

/** Has conversation `conversation` of `session` (its default without) work in `folder` of `machine`; `null`: nowhere. */
export async function moveTo(
	things: Tree["things"],
	session: WorkspaceId,
	location: { readonly machine: MachineId; readonly folder: string } | null,
): Promise<void> {
	const places = await things.placesIn(session);
	const thing = places.map((place) => idOf(AgentKind, place)).find((id) => id !== undefined)!;
	await ownerCalls(AgentKind.name, { workspace: session, thing }, "moveLocation", { location });
}

/**
 * A page of the world over `files`: the session works at `w` of the home folder, or `nowhere`; the reader has Use of This
 * device, Read, or doesn't see it (`access`).
 */
export async function filesPage({
	files = TREE,
	access = "use",
	nowhere = false,
	...options
}: Omit<ComponentPageOptions, "address" | "as"> & {
	readonly files?: Readonly<Record<string, Node>>;
	readonly access?: "use" | "read" | "none";
	readonly nowhere?: boolean;
} = {}): Promise<FilesPage> {
	return worldPage(
		{ as: access === "read" ? "viewer" : "editor", builtIns: ["things"], facets: [FILES_WORDS], ...options },
		async (tree) => {
			const { pi, things, place, role, team } = tree;
			const machine = await thisDevice(tree);
			const home = await machineTree({ w: folder, ...files });
			const dir = `${home}/w`;
			const location = { kind: "folder", location: { machine, folder: dir as FolderPath } };
			const session = sessionOf(await place("Deploy fix", team, SessionWorkspace, { location }));
			if (nowhere) await moveTo(things, session, null);
			if (access === "none") await role(pi, "none", { thing: machine });
			return { machine, home, dir, session };
		},
	);
}
