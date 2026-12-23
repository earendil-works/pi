// The coding app in a component test's page, on its real server (what `coding-world.ts` is for the page tests): Pi, opening
// with the coding app, > p3, a project with a real folder, > the session Deploy fix; and the session Loose ends right in
// Pi, all as their owner sees them unless said; the chrome drawing the page. A case adds its own rows, and writes a
// session's conversation as an agent would (`written`), through the session's own worker; what only the session's agents
// may do to it, name a subagent or make a conversation main, is `asAgent`'s (`component-world.node.ts`).
//
// A test file using it names the writer's plugin where it writes: `// roam-test: plugins test/plugins/transcript-answer`.

import {
	BACKGROUND_CONTEXT,
	type PiRoamPrincipal,
	type PluginFacet,
	type Reference,
	type SessionId,
	sessionOf,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { CodingApp, Project } from "@earendil-works/pi-roam/v1/coding";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import type { ComponentPage, ComponentPageOptions } from "@earendil-works/pi-roam/v1/testing/component";
import { componentOf, useRegistry } from "@earendil-works/pi-roam/v1/web";
import { type ComponentEntry, PageRoot } from "@earendil-works/pi-roam/v1/web/kit";
import { SubagentsBar } from "@earendil-works/pi-roam/v1/web/subagents";
import { SessionComposer, Transcript } from "@earendil-works/pi-roam/v1/web/transcript";
import { homeFolder } from "./component-world.node.ts";
import { TranscriptAnswer } from "./plugins/transcript-answer/contract.ts";
import { type Tree, worldPage } from "./world-page.tsx";

/** The world's places, made before the page opens. */
export type CodingPlaces = {
	readonly pi: WorkspaceId;
	readonly p3: WorkspaceId;
	readonly deployFix: SessionId;
	readonly loose: SessionId;
};

/** The case's server, with the world's places made. */
export type CodingTree = Tree & CodingPlaces & { session(name: string, workspace?: WorkspaceId): Promise<SessionId> };

/** A contract whose new holds fail, and what they say. */
export type Refusal = readonly [Type: { readonly name: string }, words: string];

/** The transcript, the composer and the subagents' bar as marked places: for a case about what is around them. */
const AROUND: readonly ComponentEntry[] = [
	componentOf(Transcript, () => <div data-fake-transcript="" />, { replaces: true }),
	componentOf(SessionComposer, () => <div data-fake-composer="" />, { replaces: true }),
	componentOf(SubagentsBar, () => null),
];

/** The built-in plugins whose page facets the app's frame draws or asks. */
const FRAME = ["chrome", "coding", "things", "layout", "preferences", "transcript", "mentions", "commands"] as const;

/** The address of `path`, Pi down to its workspace, in the coding app. */
export const at = (path: readonly WorkspaceId[]): string => `/w/${path.join("/")}?app=${CodingApp}`;

/**
 * The coding app's page, drawn, at the address `tree` answers once it made the case's own rows (`address`); what else it
 * answers comes back beside the page and the world's ids. `conversations`: the transcript and the composer are the
 * transcript plugin's own. `refused`: the holds that fail from the page's first render on;
 * `prepare`: what else to set on the page before it (`page.calls`, its clock). As someone else than the owner (`as: "outsider"`), give them their roles in `tree`.
 */
export async function codingPage<
	T extends { readonly address: string; readonly refused?: readonly Refusal[]; prepare?(page: ComponentPage): void },
>(
	{
		conversations = false,
		builtIns = [],
		facets = [],
		components = [],
		...options
	}: Omit<ComponentPageOptions, "address"> & {
		readonly conversations?: boolean;
		readonly facets?: readonly PluginFacet<PiRoamPrincipal>[];
	},
	tree: (at: CodingTree) => Promise<T> | T,
): Promise<T & CodingPlaces & { readonly page: ComponentPage }> {
	const { page, ...made } = await worldPage(
		{
			as: "owner",
			...options,
			builtIns: [...FRAME, ...builtIns],
			facets,
			components: [...(conversations ? [] : AROUND), ...components],
		},
		async (world) => {
			const { things, place, pi, team } = world;
			const session = async (name: string, workspace: WorkspaceId = pi) =>
				sessionOf(await place(name, workspace, SessionWorkspace));
			// The app's lists are of Pi's places: this world's alone.
			await things.removeWorkspace({ workspace: team });
			await things.setOpensWith({ workspace: pi, opensWith: { kind: "app", app: CodingApp } });
			const p3 = await place("p3", pi, Project, { folder: await homeFolder("p3") });
			const places = { pi, p3, deployFix: await session("Deploy fix", p3), loose: await session("Loose ends") };
			return { ...(await tree({ ...world, ...places, session })), ...places };
		},
	);
	for (const [Type, words] of made.refused ?? []) page.calls.refuseHolds(Type, words);
	made.prepare?.(page);
	page.render(<Root />);
	return { ...(made as T & CodingPlaces), page };
}

/** Writes into `session`'s conversation as its agent and its people do: an answer, a step, a call, an input, a run. */
export function written(page: ComponentPage, session: SessionId): Promise<Reference<typeof TranscriptAnswer>> {
	return page.host.get(TranscriptAnswer, { session }, BACKGROUND_CONTEXT);
}

/** The page's root, as the page draws it: the chrome's frame. */
function Root() {
	const Frame = useRegistry(PageRoot);
	return Frame === undefined ? null : <Frame />;
}
