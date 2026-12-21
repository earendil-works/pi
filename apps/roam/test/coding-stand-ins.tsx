// The coding app's page tests' world on page stand-ins (the browser's `test/coding-world.ts`): Pi (opening with the
// coding app) > p3, a project, with the session Deploy fix, and the session Loose ends right in Pi, seen by Anna, the
// owner, each session with its agent thing (`test/agent-stand-in.ts`); the page's root the chrome's (`PageRoot`), with
// the chrome's, the coding plugin's, the things', the layout's and the preferences' real page facets (the mentions
// plugin's for its registry), at an address; `ThingPlace` answering where each thing of the tree lives; who is here in
// a session, the owner's plugins and the dock's elevations served quiet (no one, nothing changed, none), so no hold of
// the frame waits unbound; a pick from the session area's "+" menu (`addView`). The coding plugin's tests and those of
// plugins drawn in its frame (the subagents') use it.

import {
	AgentElevation,
	allow,
	type Context,
	constant,
	defineFacet,
	deny,
	type KindName,
	type OpensWith,
	ordered,
	type PiRoamPrincipal,
	type PluginFacet,
	RequestInbox,
	SessionElevations,
	type SessionId,
	sessionOf,
	type ThingId,
	ThingPlace,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { CodingApp, Project } from "@earendil-works/pi-roam/v1/coding";
import type { PluginsStatus } from "@earendil-works/pi-roam/v1/control";
import { ListedProvider, type ProviderId, SessionModels } from "@earendil-works/pi-roam/v1/providers";
import { SessionPresence, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ids, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import {
	type PageStandIns,
	pageStandIns,
	type StandIn,
	type StandInAnswers,
	type StandInPlace,
	type StandInThing,
	type StandInValue,
	standInRows,
	standInValue,
} from "@earendil-works/pi-roam/v1/testing/page";
import { componentOf, useRegistry } from "@earendil-works/pi-roam/v1/web";
import { CommandMenuOpener } from "@earendil-works/pi-roam/v1/web/commands";
import { type ComponentEntry, PageRoot } from "@earendil-works/pi-roam/v1/web/kit";
import { SubagentsBar } from "@earendil-works/pi-roam/v1/web/subagents";
import { SessionComposer, Transcript } from "@earendil-works/pi-roam/v1/web/transcript";
import { waitFor } from "@testing-library/dom";
import { type AgentsStandIn, agentRow, agentsStandIn } from "./agent-stand-in.ts";
import type { ConversationStandIn } from "./conversation-stand-in.ts";
import { ownerPluginsStandIn } from "./owner-plugins-stand-in.ts";
import { pathTo } from "./page-tools.ts";

export const PI = ids.workspace("pi");
export const P3 = ids.workspace("p3");
export const DEPLOY_FIX = ids.session("deploy-fix");
export const LOOSE = ids.session("loose");

/** An editor's Workspace ticks at a place. */
const EDITOR: StandInPlace["ticks"] = ["move", "rename", "hide", "share"];

/** A session, its agent thing in it (`agentRow`), and `things`. */
export function sessionPlace(workspace: SessionId, name: string, things: readonly StandInThing[] = []): StandInPlace {
	return { workspace, kind: SessionWorkspace.name, name, things: [agentRow(workspace), ...things] };
}

/**
 * The transcript and the composer (the transcript plugin's, loaded for its registry of session parts) and the subagents'
 * bar, stood in: marked places.
 */
const COMPONENTS: readonly ComponentEntry[] = [
	componentOf(Transcript, () => <div data-fake-transcript="" />, { replaces: true }),
	componentOf(SessionComposer, () => <div data-fake-composer="" />, { replaces: true }),
	componentOf(SubagentsBar, () => null),
];

/** The tree: Pi > p3 > Deploy fix, and Loose ends in Pi; `inP3` and `inPi` the places and things a case adds. */
function tree(more: Extras): StandInPlace {
	return {
		workspace: PI,
		kind: ids.kind("pi.things.pi"),
		name: "Root",
		...(more.piOpensWith === null ? {} : { opensWith: more.piOpensWith ?? { kind: "app", app: CodingApp } }),
		ticks: EDITOR,
		// Anna's own role: an owner's Admin at Pi (`RolePlaces`: Pi and every place below).
		role: "admin",
		makes: more.piMakes ?? [SessionWorkspace.name, Project.name],
		things: more.thingsInPi ?? [],
		children: [
			{
				workspace: P3,
				kind: Project.name,
				name: "p3",
				makes: [SessionWorkspace.name, ...(more.p3Makes ?? [])],
				...(more.p3OpensWith === undefined ? {} : { opensWith: more.p3OpensWith }),
				things: more.thingsInP3 ?? [],
				children: [
					{
						...sessionPlace(DEPLOY_FIX, "Deploy fix", more.thingsInDeployFix),
						...(more.deployFixMakes === undefined ? {} : { makes: more.deployFixMakes }),
					},
					...(more.inP3 ?? []),
				],
			},
			sessionPlace(LOOSE, "Loose ends", more.thingsInLoose),
			...(more.inPi ?? []),
		],
	};
}

/**
 * The sessions whose agent things a world serves: those of `tree`, and those whose conversations a case gives (a session
 * the case adds live).
 */
function agentSessions(tree: StandInPlace, conversations: readonly ConversationStandIn[]): SessionId[] {
	const inTree = (place: StandInPlace): SessionId[] => [
		...(place.kind === SessionWorkspace.name ? [sessionOf(place.workspace)] : []),
		...(place.children ?? []).flatMap(inTree),
	];
	const given = conversations.flatMap(({ standIn }) => (standIn.session === undefined ? [] : [standIn.session]));
	return [...new Set([...inTree(tree), ...given])];
}

/** What a case adds to the world. */
export type Extras = {
	readonly inPi?: readonly StandInPlace[];
	readonly inP3?: readonly StandInPlace[];
	readonly thingsInPi?: readonly StandInThing[];
	readonly thingsInP3?: readonly StandInThing[];
	readonly thingsInLoose?: readonly StandInThing[];
	readonly thingsInDeployFix?: readonly StandInThing[];
	/** What p3 opens with (by default nothing of its own: the coding app, from Pi). */
	readonly p3OpensWith?: OpensWith;
	/** The kinds Pi offers to make, by default sessions and projects. */
	readonly piMakes?: StandInPlace["makes"];
	/** The kinds p3 makes besides sessions. */
	readonly p3Makes?: readonly KindName[];
	/** The kinds the session Deploy fix offers to make (by default none). */
	readonly deployFixMakes?: StandInPlace["makes"];
	/** What Pi opens with (by default the coding app; `null`: nothing). */
	readonly piOpensWith?: OpensWith | null;
};

/**
 * `ThingPlace` as the World answers the owner: the place each thing of `tree` lives in; denied for every other thing.
 */
function thingPlaces(tree: StandInPlace): StandIn {
	const places = new Map<ThingId, WorkspaceId>();
	const walk = (place: StandInPlace) => {
		for (const { thing } of place.things ?? []) places.set(thing, place.workspace);
		for (const child of place.children ?? []) walk(child);
	};
	walk(tree);
	return {
		serve: (host) =>
			host.serve(ThingPlace, ({ thing }) => ({ workspace: constant(places.get(thing)!) }), {
				admit: ({ thing }) => constant(places.has(thing) ? allow({}) : deny("test: no such thing")),
			}),
	};
}

/**
 * What the coding app's frame holds of other plugins' servers, served quiet, so a hold never waits unbound (reported
 * once a case outlasts five seconds): who is here in a session (no one), and the owner's plugins
 * (`ownerPluginsStandIn`: `status`, nothing listed).
 */
function quiet(status: StandInValue<PluginsStatus>): readonly StandIn[] {
	return [
		...ownerPluginsStandIn(status),
		{
			serve: (host) => {
				host.serve(SessionPresence, () => ({ count: constant(0), first: constant([]) }), {
					admit: () => constant(allow({})),
				});
			},
		},
	];
}

// Without the commands plugin, useOpenCommandMenu should read undefined without waiting on an unserved registry.
const NO_COMMAND_MENU = {
	name: "test.no-command-menu",
	facet: defineFacet((host) => host.serve(CommandMenuOpener, { compose: () => undefined })),
};

/** The session dock's elevations (`SessionElevations`): none, so its hold never waits unbound under a slow run. */
const NO_ELEVATIONS: StandIn = {
	serve: (host) => {
		const listed = standInRows("elevations", ordered(AgentElevation, { key: ["at"] }), []);
		listed.serve(host);
		host.serve(
			SessionElevations,
			(_params, _principal, _admitted, self) => ({
				elevations: listed.list(self, "elevations").value,
				takeBack: async () => null,
			}),
			{ admit: () => constant(allow({})) },
		);
	},
};

const EMPTY_INBOX: StandIn = {
	serve: (host) =>
		host.serve(
			RequestInbox,
			() => ({
				revision: constant(""),
				count: async () => 0,
				page: async () => ({ rows: [] }),
				actionablePage: async () => ({ rows: [] }),
			}),
			{ admit: () => constant(allow({})) },
		),
};

/** The address of `path` (Pi down to its workspace) in the coding app. */
export function at(path: readonly (typeof PI | SessionId)[]): string {
	return pathTo(path, `?app=${CodingApp}`);
}

/**
 * Picks side entry `part` from a "+" menu of the session's area: the one `add` finds, by default the first (on a
 * desktop the first group's, on a phone the strip's chip), once drawn.
 */
export async function addView(page: PageStandIns, part: string, add = "[data-coding-add]"): Promise<void> {
	await page.user.click(await drawn(add));
	await page.user.click(await drawn(`[data-coding-add-menu] [data-coding-add-item='${part}']`));
}

/** The first element `selector` finds, once drawn. */
function drawn(selector: string): Promise<HTMLElement> {
	return waitFor(() => {
		const found = document.querySelector<HTMLElement>(selector);
		if (found === null) throw new Error(`${selector} not drawn`);
		return found;
	});
}

/** The page's root, as the page draws it: the chrome's frame. */
export function Root() {
	const Frame = useRegistry(PageRoot);
	return Frame === undefined ? null : <Frame />;
}

/** The coding app's page at `address`, at `viewport`, drawn. */
export async function codingStandIns(
	options: Extras & {
		readonly address: string;
		readonly viewport?: Viewport;
		readonly facets?: readonly PluginFacet<PiRoamPrincipal>[];
		readonly serve?: readonly StandIn[];
		readonly allowWarnings?: string;
		readonly kinds?: Parameters<typeof pageStandIns>[0]["kinds"];
		readonly answers?: StandInAnswers;
		/** What `localStorage` holds when the page starts (a page loaded again: the last one's). */
		readonly storage?: Readonly<Record<string, string>>;
		/**
		 * The sessions' conversations (`test/conversation-stand-in.ts`): given, the transcript and the composer are the
		 * transcript plugin's own, drawing them.
		 */
		readonly conversations?: readonly ConversationStandIn[];
		/**
		 * The sessions' agent things (`test/agent-stand-in.ts`), for a case that writes them: of every session of the tree
		 * and of those `conversations` names (by default each with its main conversation alone).
		 */
		readonly agents?: AgentsStandIn;
		/** More built-in plugins' real page facets (a thing kind's views: `["markdown-documents"]`). */
		readonly builtIns?: readonly string[];
		/** What the owner's plugins say (`ControlPlugins.status`): by default nothing changed. */
		readonly pluginsStatus?: StandInValue<PluginsStatus>;
		/** The Inbox's own server object, empty unless the case supplies it. */
		readonly requestInbox?: StandIn;
		/** The session dock's elevations (`SessionElevations`), none unless the case supplies them. */
		readonly sessionElevations?: StandIn;
		/** The Pi's public base (`PublicBase`; by default none: links at the page's own). */
		readonly publicBase?: string;
		/** The contracts whose holds fail from the page's first render (`behavior.failHolds`), with the test's words. */
		readonly failHolds?: readonly { readonly name: string }[];
	},
	context: Context,
): Promise<PageStandIns> {
	const world = tree(options);
	const page = await pageStandIns(
		{
			as: { person: ids.person("anna"), name: "Anna", owner: true },
			tree: world,
			serve: [
				...(options.agents ?? agentsStandIn(agentSessions(world, options.conversations ?? []))).standIns,
				thingPlaces(world),
				...quiet(options.pluginsStatus ?? standInValue<PluginsStatus>({ kind: "none" })),
				options.requestInbox ?? EMPTY_INBOX,
				options.sessionElevations ?? NO_ELEVATIONS,
				...(options.conversations ?? []).map(({ standIn }) => standIn),
				...(options.serve ?? []),
			],
			components: options.conversations === undefined ? COMPONENTS : [],
			// The transcript's list, sized: it draws its rows (jsdom lays nothing out).
			sizes: [{ selector: "[data-transcript-scroller]", height: 800, width: 600 }],
			// The mentions plugin's for its registry of mention types (the composer reads it).
			builtIns: [
				"chrome",
				"coding",
				"things",
				"layout",
				"preferences",
				"transcript",
				"mentions",
				...(options.builtIns ?? []),
			],
			facets: [...(options.builtIns?.includes("commands") ? [] : [NO_COMMAND_MENU]), ...(options.facets ?? [])],
			address: options.address,
			// Sessions and projects as the server views them (their make sheets offer them).
			workspaceKinds: [SessionWorkspace, Project],
			...(options.kinds === undefined ? {} : { kinds: options.kinds }),
			...(options.answers === undefined ? {} : { answers: options.answers }),
			...(options.storage === undefined ? {} : { storage: options.storage }),
			...(options.viewport === undefined ? {} : { viewport: options.viewport }),
			...(options.allowWarnings === undefined ? {} : { allowWarnings: options.allowWarnings }),
			...(options.publicBase === undefined ? {} : { publicBase: options.publicBase }),
		},
		context,
	);
	for (const Type of options.failHolds ?? []) page.behavior.failHolds(Type, "test: this hold fails");
	page.render(<Root />);
	return page;
}

/**
 * The models a new session (or a session's agents) gets anywhere: the providers `providers` holds (by default none: the
 * first-login ask, the composer's "no model"), none listed; its calls recorded and answered by the case.
 */
export function sessionModels(providers: StandInValue<ProviderId[]> = standInValue<ProviderId[]>([])): StandIn {
	const listed = standInRows("listed", ordered(ListedProvider, { key: ["provider"] }), []);
	return {
		serve: (host, calls) => {
			listed.serve(host);
			host.serve(
				SessionModels,
				(params, _principal, _admitted, self) => ({
					complete: constant(true),
					providers: providers.watch(self),
					listed: listed.list(self, "listed").value,
					definition: (args, ctx) =>
						calls.answer({ contract: SessionModels.name, params, method: "definition", args }, ctx),
					list: (args, ctx) => calls.answer({ contract: SessionModels.name, params, method: "list", args }, ctx),
					typed: (args, ctx) => calls.answer({ contract: SessionModels.name, params, method: "typed", args }, ctx),
				}),
				{ admit: () => constant(allow({})) },
			);
		},
	};
}
