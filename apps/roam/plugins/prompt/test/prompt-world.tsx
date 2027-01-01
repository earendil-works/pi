// The prompt plugin's component tests' world on the real server: This device's home with the case's files; the Pi as its
// first start seeds it (its AGENTS.md files, skills and prompt templates, Session defaults with no location: a scratch
// folder on This device, whose files are its home's); the project "webshop" below it, in the home's folder `WORK`, where
// its new sessions start; the session "Fix" below that, working there. Drawn by the case: a kind's Settings part as a
// place's Settings face draws a thing from above (read only below the place it lives in), or a composer. A file on it
// names `// roam-test: server plugins/prompt/test/home-service.ts`.

import { type AnyKind, type IdOf, sessionOf, type ThingId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { type SendPart, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ROOT_CONVERSATION } from "@earendil-works/pi-roam/v1/testing";
import type { ComponentPage, ComponentPageOptions } from "@earendil-works/pi-roam/v1/testing/component";
import { Composer } from "@earendil-works/pi-roam/v1/web/transcript";
import { waitFor } from "@testing-library/dom";
import { homeFolder } from "../../../test/component-world.node.ts";
import { present, type Tree, worldPage } from "../../../test/world-page.tsx";
import type { AgentsFilesKind, SkillsKind, TemplatesKind } from "../contract.ts";
import { homes, turnedAt, write } from "./prompt-case.node.ts";

/** The folder the project is in and its session works in, below This device's home. */
export const WORK = "webshop";

/** A part's route: none. */
export const NO_ROUTE = { value: undefined, inner: [], go: () => {}, replace: () => {} };

/** A case's world. */
export type PromptPlaces = {
	readonly pi: WorkspaceId;
	readonly project: WorkspaceId;
	readonly session: WorkspaceId;
	/** This device's home, and the folder the session works in. */
	readonly home: string;
	readonly work: string;
};

/**
 * The page of a case, nothing drawn yet, over `files` (each by its path below This device's home): its owner's, or an
 * Editor's of the Pi (`as: "outsider"`); `tree` makes the case's own rows.
 */
export async function promptPage<T extends object>(
	{
		files = {},
		...options
	}: Omit<ComponentPageOptions, "address"> & { readonly files?: Readonly<Record<string, string>> } = {},
	tree: (at: Tree & PromptPlaces) => Promise<T> = async () => ({}) as T,
): Promise<T & PromptPlaces & { readonly page: ComponentPage }> {
	const { page, rows, places } = await worldPage(
		{ as: "owner", builtIns: ["things", "harness", "transcript", "preferences", "mentions"], ...options },
		async (at) => {
			if (options.as === "outsider") await at.role(at.pi, "editor");
			const work = await homeFolder(WORK);
			await write(files);
			const project = await at.place("webshop", at.pi, Project, { folder: work });
			const session = await at.place("Fix", project, SessionWorkspace);
			const places = { pi: at.pi, project, session, home: (await homes()).device, work };
			return { rows: await tree({ ...at, ...places }), places };
		},
	);
	return { ...rows, ...places, page };
}

/** The Pi's thing of `Kind` its first start made. */
export async function seeded<K extends AnyKind>(page: ComponentPage, Kind: K): Promise<IdOf<K>> {
	const row = (await page.things.placesIn(page.pi)).find(({ kind }) => kind === Kind.name);
	if (row === undefined) throw new Error(`no ${Kind.name} in Global`);
	// The row's kind is `Kind`: its thing's id is one of that kind.
	return row.thing as IdOf<K>;
}

/** This device's id. */
export async function thisDevice(page: ComponentPage): Promise<ThingId> {
	return (await page.things.placesIn(page.pi)).find(({ kind }) => kind === "pi.environments.this-device")!.thing;
}

/** The locations the page asked list `List` for, as its holds name them: its place, machine and folder. */
export const listedAt = (page: ComponentPage, List: { readonly name: string }): unknown[] =>
	page.frames
		.holds()
		.filter(({ contract }) => contract === List.name)
		.map(({ params }) => JSON.parse(params));

/** The lines of the row `selector` names, once it shows. */
export const rowLines = async (selector: string) => ((await present(selector)).textContent ?? "").split("\n");

/** The text of what `selector` finds, once it is `text`. */
export const reads = (selector: string, text: string) =>
	waitFor(() => {
		const found = document.querySelector(selector)?.textContent;
		if (found !== text) throw new Error(`${selector} reads ${JSON.stringify(found)}, not ${JSON.stringify(text)}`);
	});

/** The session's address in a composer: its workspace and session. */
const whereOf = (session: WorkspaceId) => ({ workspace: session, session: sessionOf(session) });

/** Turns switch `name` of the Pi's thing of `Kind` there, as another page of its owner's does. */
export async function turned(
	page: ComponentPage,
	Kind: typeof SkillsKind | typeof TemplatesKind | typeof AgentsFilesKind,
	name: string,
	on: boolean,
): Promise<void> {
	await turnedAt(page.pi, Kind.name, await seeded(page, Kind), { [name]: on });
}

/** The switches the page's own acts set, each call's. */
export const setsOf = (page: ComponentPage) =>
	page.calls.log.filter(({ method }) => method === "set").map(({ args }) => args[0]);

/** The composer of the session Fix, or the start screen's at the project, and what it sent. */
export async function promptComposer(
	options: Parameters<typeof promptPage>[0] & { readonly at?: "session" | "start" },
	tree?: (at: Tree & PromptPlaces) => Promise<object>,
) {
	const { at = "session", ...page } = options;
	const world = await promptPage(
		{ builtIns: ["things", "preferences", "transcript", "mentions", "providers", "prompt"], ...page },
		tree,
	);
	const sent: (readonly SendPart[])[] = [];
	const send = (parts: readonly SendPart[]) => {
		sent.push(parts);
		return Promise.resolve(null);
	};
	const { session, project } = world;
	const main = { ...whereOf(session), conversation: ROOT_CONVERSATION };
	world.page.render(
		at === "session" ? (
			<Composer draft={`${main.session}/1`} send={send} where={main} />
		) : (
			<Composer draft={`start/${project}`} send={send} where={{ workspace: project }} />
		),
	);
	await world.page.screen.findByRole("textbox", { name: "Message" });
	return { ...world, sent };
}
