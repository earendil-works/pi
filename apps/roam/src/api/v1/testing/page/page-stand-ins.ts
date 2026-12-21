// A page stand-in (`pageStandIns`, `/v1/testing/page`): a plugin's own page components and hooks, unchanged, on a page
// in jsdom, with no server process and no browser. The page is a real Chord host, linked in memory to a stand-in server
// host serving the things layer's objects from a model the test seeds and changes live (`model.ts`, `objects.ts`) and
// the test's own stand-ins (`stand-in.ts`; one naming a session served on that session's stand-in worker host, which
// the server reaches as its route reaches a worker); every hook of `/v1/web` is the real one (the held store, the
// things layer's holds and lists, the route, `navigate` and `redirect` through the page's history owner, the sheets),
// loaded with the base's page facets, the real built-in page facets the test names (built as a Pi builds them), the
// test's own facets, and stand-ins of other plugins' component tokens. The history is a recorded one
// (`RecordedWindow`): every move the page makes is logged with its address, the person's Back and Forward are the
// test's. Its window is its own (`window.ts`), with the viewport and colour scheme the test gives the media queries
// (`media.ts`). It records the methods the page calls, the renders (`renders.ts`), the hosts' errors, React's and every
// `console.error` (the base's `reportError` among them). Each resource adds its closer as it is acquired: the close
// (and a start that fails) runs them all, the last first, so nothing of a page (a lingering hold's timer, a traversal,
// a media listener, a host) outlives it.

import {
	createHost,
	followActiveLanguage,
	type HostError,
	memoryLinkPair,
	translationsFacet,
} from "@earendil-works/chord";
import { HostProvider } from "@earendil-works/chord/react";
import { MarkdownEnginesProvider } from "@earendil-works/elanor-markdown/react";
import {
	type AnyKind,
	type ArchivedRow,
	type Context,
	defineFacet,
	type Host,
	type JsonValue,
	type KeptFrom,
	type LinkRow,
	type Makes,
	type PersonId,
	type PiRoamPrincipal,
	type PluginFacet,
	type Preference,
	Server,
	Session,
	type SessionId,
	type ShareRow,
	type ThingId,
	type ThingOrWorkspaceId,
	type ViewId,
	type WorkspaceId,
	type WorkspaceKind,
} from "@earendil-works/pi-roam/v1";
import { Components, useRegistry } from "@earendil-works/pi-roam/v1/web";
import { type ComponentEntry, PageHolds } from "@earendil-works/pi-roam/v1/web/kit";
import { type BoundFunctions, getQueriesForElement, type queries } from "@testing-library/dom";
import { type UserEvent, userEvent } from "@testing-library/user-event";
import type { JSDOM } from "jsdom";
import { createElement, Fragment, type ReactNode, StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { callerKey, SERVER, workerPrincipal } from "../../../../app.ts";
import type { FilePolicyRow } from "../../../../things/file-policy.ts";
import { thingsPageFacet } from "../../../../things/page-registries.ts";
import { Pi } from "../../../../things/workspace.ts";
import { type PageEngines, pageEngines } from "../../../../web/engines.ts";
import { pageFacet } from "../../../../web/page-facet.ts";
import { WEB_MODULES } from "../../../../web/web-modules.ts";
import { CodeTokenizerContext } from "../../web/code-colors.ts";
import { PageCommandScope } from "../../web/command-scope.ts";
import { heldStoreOf } from "../../web/held-store.ts";
import type { HistoryWindow } from "../../web/page-history.ts";
import { RemountAtApplies } from "../../web/remount.ts";
import { startHistoryOf } from "../../web/route.ts";
import { DESKTOP, type Viewport } from "../browser.ts";
import { builtFacet, builtInPlugin } from "../plugin-facet.ts";
import { ids } from "../test-ids.ts";
import { WARNING_LINE } from "../warning-line.ts";
import { type StandInAnswers, type StandInCall, StandInCalls } from "./calls.ts";
import { recordedLink, type StandInFrames } from "./frames.ts";
import { containerKinds } from "./kinds.ts";
import { StandInMedia } from "./media.ts";
import {
	type StandInAgent,
	type StandInFacts,
	type StandInGroup,
	StandInModel,
	type StandInPerson,
	type StandInPiPerson,
	type StandInPlace,
	type StandInPreference,
	type StandInSelection,
	type StandInThing,
	type Standing,
} from "./model.ts";
import { serveStandIns } from "./objects.ts";
import { errorsReporter, PageErrors } from "./page-errors.ts";
import { servePeople } from "./people-objects.ts";
import { standInsPlugin } from "./plugin.ts";
import { type Move, RecordedWindow } from "./recorded-window.ts";
import { listen, type Renders } from "./renders.ts";
import type { StandIn } from "./stand-in.ts";
import { type ElementSize, openWindow } from "./window.ts";

/** What a page stand-in starts with (each left out as its doc says). */
export type PageStandInsOptions = {
	/**
	 * Who the page is signed in as: by default Anna, no owner. Where `people` has their row, the row is who they are (and
	 * must name them as this does).
	 */
	readonly as?: { readonly person: PersonId; readonly name: string; readonly owner?: boolean };
	/** Pi and the places below it, with the person's ticks, facts, marks and things (by default Pi alone). */
	readonly tree?: StandInPlace;
	/** Each Selection's rows under a workspace, in its order. */
	readonly selections?: readonly StandInSelection[];
	/** The person's preferences' values (others answer their defaults). */
	readonly preferences?: readonly StandInPreference[];
	/** The install's default app (by default none). */
	readonly defaultApp?: ViewId | null;
	/**
	 * The Pi's people as the owners' All people lists them (`Person` shows each, and only these: the page's own person
	 * among them to hold theirs; by default none).
	 */
	readonly people?: readonly StandInPiPerson[];
	/** The Pi's groups, each with its members (All groups, `Group`, a person's groups, the pickers; by default none). */
	readonly groups?: readonly StandInGroup[];
	/** The sessions' agents the agents picker offers (`AgentsPicker`, paged by 50, searched; by default none). */
	readonly agents?: readonly StandInAgent[];
	/**
	 * The test's own stand-ins served beside the things layer's: a kind's objects (`standIn`), the rows of their lists
	 * (`standInRows`), any other contract's object (a `StandIn` of the test's own: `{ serve: (host, calls) => … }`); one
	 * with `session` on that session's stand-in worker host (a contract a session's worker serves).
	 */
	readonly serve?: readonly StandIn[];
	/**
	 * The thing kinds `ThingKindsView` names, each viewed as the server registers it (`kinds.ts`; by default none: an
	 * add sheet offers only the kinds both `makes` and this name).
	 */
	readonly kinds?: readonly AnyKind[];
	/**
	 * The workspace kinds `ThingKindsView` names besides Pi (always named, as every server registers it), each viewed
	 * as the server registers it.
	 */
	readonly workspaceKinds?: readonly WorkspaceKind[];
	/**
	 * What the config files fix on seeded kinds, as `FilePolicy` names it (its seed, lock and defaults per kind; by
	 * default nothing: no file sets a value or a lock).
	 */
	readonly filePolicy?: readonly FilePolicyRow[];
	/**
	 * Where the Pi's links to share start (`PublicBase`'s `base`: a relay's page of the Pi or a host name's origin; by
	 * default its host name's origin, else none: links use the page's origin).
	 */
	readonly publicBase?: string;
	/** The Pi's host name's origin (`PublicBase`'s `host`; by default none). */
	readonly publicHost?: string;
	/** How the page's calls are answered (see `StandInAnswers`; by default none is: every call is refused). */
	readonly answers?: StandInAnswers;
	/** Stand-ins of other plugins' component tokens (`componentOf(SessionFrame, Fake)`). */
	readonly components?: readonly ComponentEntry[];
	/** The plugin's own page facets, by their plugin's name (its folder's: `{ name: "markdown-documents", facet: documentsWeb }`). */
	readonly facets?: readonly PluginFacet<PiRoamPrincipal>[];
	/** The built-in plugins whose real page facets load, by folder (`["layout"]`), built as a Pi builds them. */
	readonly builtIns?: readonly string[];
	/** The page's address (a path and query), by default home (`/`). */
	readonly address?: string;
	/** The viewport the media queries answer from (`PHONE`, `DESKTOP`: by default the desktop's). */
	readonly viewport?: Viewport;
	/** The colour scheme the media queries answer from (by default light). */
	readonly colorScheme?: "light" | "dark";
	/** The device's language (by default English). */
	readonly language?: string;
	/** What `localStorage` holds when the page starts (a stored slot's record). */
	readonly storage?: Readonly<Record<string, string>>;
	/**
	 * Sizes of the elements their selectors match (`{ selector, height?, width? }`: their `clientHeight` and
	 * `clientWidth`; by default every element's are 0): a virtual list's scroller given a height draws its rows. Sizes
	 * only, no layout.
	 */
	readonly sizes?: readonly ElementSize[];
	/**
	 * Why this test lets the page warn (`reportWarning`): with it, warnings are kept in `warnings` only; without it each
	 * one is an error too, and `close` throws naming them, one written as the page closes included (a member read and
	 * never used, reported as its component unmounts).
	 */
	readonly allowWarnings?: string;
	/**
	 * Why this test crashes a view on purpose (React reports an error: uncaught, or caught by an error boundary): with
	 * it, its waits go on past such an error, which stays in `errors` for the test to read; without it a Testing Library
	 * wait of a case using the page fails at once, naming the error.
	 */
	readonly expectErrors?: string;
};

/** The setters that change what the page's server shows, live (`StandInModel`'s), and the device's. */
export type StandInBehavior = {
	setFacts(row: ThingOrWorkspaceId, facts: StandInFacts): void;
	setMark(row: ThingOrWorkspaceId, mark: string, value: boolean | number | string): void;
	/**
	 * How the person stands at a place (a tick list, `"inert"`, or `"none"`: denied), or their ticks on a thing (`[]`:
	 * not let in: out of the things list, bare in the management listing).
	 */
	setTicks(row: ThingOrWorkspaceId, ticks: Standing | readonly string[]): void;
	/** What the person may make at a place (`make` granted while it offers anything), sorted as the server sorts it. */
	setMakes(workspace: WorkspaceId, makes: Makes): void;
	rename(row: ThingOrWorkspaceId, name: string): void;
	/** Who keeps a thing from which config file (`null`: nobody), as a keeper's layer change does. */
	setKept(thing: ThingId, kept: KeptFrom | null): void;
	addChild(parent: WorkspaceId, place: StandInPlace): void;
	removeChild(workspace: WorkspaceId): void;
	setThings(workspace: WorkspaceId, things: readonly StandInThing[]): void;
	/** The parties with a role at a place, or on a thing, as its Share lists them. */
	setPeople(row: ThingOrWorkspaceId, people: readonly ShareRow[]): void;
	/** A place's open invite links. */
	setInvites(workspace: WorkspaceId, invites: readonly LinkRow[]): void;
	/**
	 * The Pi's people (All people, `Person`, the people picker; the signed-in person's own row: who `Me` says they are,
	 * a rename or an owner made or unmade).
	 */
	setPiPeople(people: readonly StandInPiPerson[]): void;
	/** The Pi's groups (All groups, `Group`, a person's groups, the pickers' groups). */
	setGroups(groups: readonly StandInGroup[]): void;
	/** The archived places below a place, as its archive lists them. */
	setArchived(workspace: WorkspaceId, archived: readonly ArchivedRow[]): void;
	/** A Selection's rows under a workspace, in its order (a row left out: aged out). */
	setRows(selection: { readonly name: string }, workspace: WorkspaceId, rows: readonly ThingOrWorkspaceId[]): void;
	setPreference(preference: Preference, value: JsonValue): void;
	/**
	 * Makes the page's new acquisitions of `Type` (by its contract's name: each plugin bundles its own copy) fail with
	 * `words` (`null`: acquired as usual again): such a hold answers `failed`, `error` the words, as a hold the host
	 * refused does; the held store's report of it is the test's own, never one of `errors`. Only a new acquisition
	 * fails: a reference held already, or lingering (a reader mounted again within the linger takes it back), stays as
	 * it is; and a refusal its readers share lasts until its last reader leaves.
	 */
	failHolds(Type: { readonly name: string }, words: string | null): void;
	/** The viewport (its media queries tell the page when they cross), and the colour scheme. */
	setViewport(viewport: Viewport, colorScheme?: "light" | "dark"): void;
	setLanguage(language: string): void;
};

/** A page stand-in (see the file's head). */
export type PageStandIns = {
	/** The page's host (what `HostProvider` gives its components) and the stand-in server's. */
	readonly host: Host<PiRoamPrincipal>;
	readonly server: Host<PiRoamPrincipal>;
	/**
	 * Renders `node` as the page's content: under the page's host, its Markdown engines and the code colors' Shiki (one
	 * Shiki, as the page's), and its page holds.
	 */
	render(node: ReactNode): void;
	/** Testing Library's queries over the page's document. */
	readonly screen: BoundFunctions<typeof queries>;
	/** A person's input on the page (Testing Library's `user-event`), each action after React's pending effects. */
	readonly user: UserEvent;
	readonly behavior: StandInBehavior;
	/**
	 * The moves the page made (`push`, `replace`, `traverse`, each with its address; the first its start's replace; the
	 * person's `back` and `forward` are not the page's) and the calls it made, each as it was made.
	 */
	readonly log: { readonly moves: readonly Move[]; readonly calls: readonly StandInCall[] };
	/**
	 * What the page sent its server, frame by frame, as a socket carries it (holds, releases, calls, follows; from its
	 * start on), and a gate holding frames back until the test lets them go (`frames.ts`).
	 */
	readonly frames: StandInFrames;
	/** The page's history now: its entries' addresses, the current one's place among them. */
	readonly history: { readonly index: number; readonly url: string; urls(): readonly string[] };
	/**
	 * The hosts' errors, React's, every `console.error`, the language's reports and (unless `allowWarnings`) every
	 * warning, in order. Once React reported one (uncaught, or caught by an error boundary: a view that crashed), a
	 * Testing Library wait (`waitFor`, `findBy…`, user-event's calls) of a case using the page fails at once, naming it,
	 * unless `expectErrors` says why the page crashes on purpose.
	 */
	readonly errors: readonly unknown[];
	/** Every line `reportWarning` wrote, in order. */
	readonly warnings: readonly string[];
	/**
	 * The renders of the components named `name` (a function's name; a `memo`'s, its inner function's) since the last
	 * read: each render's key (`null` without one), in the order React rendered them.
	 */
	rendered(name: string): readonly (string | null)[];
	/**
	 * The person's Back and Forward; `told: "popstate"` tells Back by `popstate` alone, as WebKit tells a cross-origin
	 * frame (no `currententrychange`).
	 */
	back(told?: "popstate"): void;
	forward(): void;
	/**
	 * Unmounts the page and lets go of every reference it held, then closes its hosts, its history (a traversal under
	 * way never lands), its window and its media queries' listeners; every step also when one before it failed, what
	 * failed thrown together (`AggregateError`).
	 */
	close(context: Context): Promise<void>;
};

/**
 * The media queries of the process: one, as the page's own narrow query is one per process
 * (`src/api/v1/web/viewport.ts`); each page stand-in sets what it answers from.
 */
const MEDIA = new StandInMedia({ viewport: DESKTOP, colorScheme: "light" });

/** A page stand-in (see the file's head), at `options.address`, its server seeded from `options`. */
export async function pageStandIns(options: PageStandInsOptions, context: Context): Promise<PageStandIns> {
	// Each resource acquired adds its closer at once, so a start that fails closes what it got, the last first.
	const closers: Closer[] = [];
	try {
		const reported = new PageErrors(options.expectErrors !== undefined);
		const { list: errors } = reported;
		const report = (error: unknown) => reported.report(error);
		const warnings: string[] = [];
		// A case that times out prints its page's errors with the waits it began (`../waits.ts`): its teardown's own
		// check of them is not reported once the case failed (a first render that threw leaves nothing else to read); and
		// its Testing Library waits fail once React reported one (`page-errors.ts`, `waits.ts`). Noted for each case
		// that uses the page: the one it starts in, and each case that renders on it (a page opened in a `beforeEach`
		// belongs to no case until then).
		const reportErrors = errorsReporter(reported);
		reportErrors();
		const renders: Renders = new Map();
		closers.push(recording(report, warnings, options.allowWarnings, renders));
		MEDIA.set({ viewport: options.viewport ?? DESKTOP, colorScheme: options.colorScheme ?? "light" });
		closers.push(() => MEDIA.end());
		const { dom, recorded } = pageWindow(options.address ?? "/", options.sizes ?? [], closers);
		for (const [key, value] of Object.entries(options.storage ?? {})) dom.window.localStorage.setItem(key, value);
		const model = new StandInModel({
			as: personOf(options),
			tree: options.tree ?? { workspace: ids.workspace("pi"), kind: Pi.name, name: "Root" },
			selections: options.selections ?? [],
			preferences: options.preferences ?? [],
			defaultApp: options.defaultApp ?? null,
			people: options.people ?? [],
			groups: options.groups ?? [],
			agents: options.agents ?? [],
		});
		const calls = new StandInCalls(options.answers ?? NO_ANSWERS);
		const { server, host, frames } = await hosts(
			options,
			{ model, person: personOf(options), calls },
			report,
			closers,
			context,
		);
		const language = await followActiveLanguage<PiRoamPrincipal>(
			host,
			[options.language ?? "en"],
			() => {},
			report,
			context,
		);
		closers.push(() => language.stop());
		const root = pageRoot(dom, (error) => reported.report(error, true));
		// Unmounted first: its holds given back, then drained (`HeldStore.drain`), so no linger outlives the page.
		closers.push(() => {
			root.unmount();
			heldStoreOf(host).drain();
		});
		// One set of engines for the page's life, as the page's entry makes it.
		const engines = pageEngines();
		return {
			host,
			server,
			render: (node) => {
				reportErrors();
				root.render(page(host, engines, node));
			},
			screen: getQueriesForElement(dom.window.document.body),
			// Each action first lets a check phase pass (user-event awaits `advanceTimers` beside its `setTimeout(0)`):
			// React's scheduler, which yields after 5 ms of work, runs a commit's effects in a later `setImmediate`, and a
			// timer may fire before it; an action then reaches a just-drawn element before its effects added its
			// listeners (a Base UI tooltip's `mouseenter`), so a hover would be lost.
			user: userEvent.setup({
				document: dom.window.document,
				advanceTimers: () => new Promise<void>((resolve) => setImmediate(resolve)),
			}),
			behavior: behaviorOf(model, language, failingHolds(host)),
			log: { moves: recorded.moves, calls: calls.log },
			frames,
			history: historyOf(recorded),
			errors,
			warnings,
			rendered: (name) => {
				const keys = renders.get(name) ?? [];
				renders.delete(name);
				return keys;
			},
			back: (told) => recorded.traverse(-1, told ?? "both"),
			forward: () => recorded.traverse(1),
			close: (ctx) => {
				// The history ends first: nothing the close does (a sheet released at the unmount, a facet's close that
				// takes a while) moves it. Its registered end stays for a start that fails.
				recorded.end();
				return closeAll(closers, ctx);
			},
		};
	} catch (error) {
		// The start's own error goes on; a closer's failure meanwhile is reported, not thrown in its place.
		await closeAll(closers, context).catch((failed: unknown) =>
			console.error("pageStandIns: closing failed", failed),
		);
		throw error;
	}
}

/** Something a page stand-in acquired, let go of at its close (the hosts' closes take a context). */
type Closer = (context: Context) => Promise<void> | void;

/** What the stand-in server serves from: the model, the person signed in, the calls' log. */
type Served = { readonly model: StandInModel; readonly person: StandInPerson; readonly calls: StandInCalls };

/** Who the page is signed in as (`options.as`, by default Anna, no owner). */
function personOf(options: PageStandInsOptions): StandInPerson {
	return {
		person: options.as?.person ?? ids.person("anna"),
		name: options.as?.name ?? "Anna",
		owner: options.as?.owner ?? false,
	};
}

/**
 * The page's window at `address` (`window.ts`), its history recorded (`RecordedWindow`, its landings moving the
 * window's address) and started as the page's entry starts it; their closes added to `closers` (the window's last,
 * after its history let go of every traversal under way).
 */
function pageWindow(
	address: string,
	sizes: readonly ElementSize[],
	closers: Closer[],
): { readonly dom: JSDOM; readonly recorded: RecordedWindow } {
	const opened: { dom?: JSDOM } = {};
	const recorded = new RecordedWindow([{ url: address }], 0, null, (url) =>
		opened.dom?.reconfigure({ url: new URL(url, opened.dom.window.location.origin).href }),
	);
	const dom = openWindow(
		address,
		{ history: recorded.history, navigation: recorded.navigation, matchMedia: MEDIA.matchMedia },
		sizes,
	);
	opened.dom = dom;
	// A traversal's `popstate` on the page's window, right after its entry change, as a browser fires it.
	recorded.addEventListener("popstate", () => dom.window.dispatchEvent(new dom.window.PopStateEvent("popstate")));
	closers.push(() => dom.window.close());
	closers.push(() => recorded.end());
	// The page's start, as its entry makes it: the sheets' coordinator, the entry keyed (`useScreenId`). The window is
	// jsdom's with the recorded history and navigation: what the history owner reads of a browser's.
	startHistoryOf(dom.window as unknown as HistoryWindow);
	return { dom, recorded };
}

/**
 * The stand-in server (the things layer's objects and the test's own, `served`), the stand-in worker host of each
 * session a stand-in names, and the page's host linked to the server as the person, with the base's page facets, the
 * built-ins' real page facets, the test's facets and its component stand-ins, their errors to `report` and their closes
 * in `closers`; throws naming the plugins that failed to load. Acquired workers first, then the server, then the page,
 * so the close (the last first) ends the page's holds, then the server and its route, and the workers last: no route
 * resolves a closed worker again for a hold still there.
 */
async function hosts(
	options: PageStandInsOptions,
	{ model, person, calls }: Served,
	report: (error: unknown) => void,
	closers: Closer[],
	context: Context,
): Promise<{
	readonly server: Host<PiRoamPrincipal>;
	readonly host: Host<PiRoamPrincipal>;
	readonly frames: StandInFrames;
}> {
	const onError = (error: HostError) => report(error);
	const standIns = options.serve ?? [];
	const workers = await sessionWorkers(standIns, calls, onError, closers, context);
	const server = createHost<PiRoamPrincipal>({
		address: Server(),
		principal: SERVER,
		principalKey: callerKey,
		onError,
	});
	closers.push((ctx) => server.close(ctx));
	const host = createHost<PiRoamPrincipal>({ principalKey: callerKey, onError });
	closers.push((ctx) => host.close(ctx));
	const served = defineFacet((serving) => {
		serveStandIns(serving, model, person, calls, {
			kinds: options.kinds ?? [],
			workspaceKinds: options.workspaceKinds ?? [],
			filePolicy: options.filePolicy ?? [],
			publicBase: options.publicBase ?? options.publicHost ?? null,
			publicHost: options.publicHost ?? null,
		});
		servePeople(serving, model, calls, containerKinds(options.workspaceKinds ?? []));
		for (const standIn of standIns) if (standIn.session === undefined) standIn.serve(serving, calls);
	});
	// A session's worker reached as the server's route reaches it (`server.ts`, `host.route(Session, …)`): the worker's
	// host connected over a link to the server as its parent, trusted both ways, the server taking it as the session's
	// worker. A session no stand-in names has none: its hold is refused (`forbidden`), whether or not another is named.
	server.route(
		Session,
		{
			authorize: (_principal, { params: { session } }) => workers.has(session),
			resolve: async ({ params: { session } }, routing) => {
				const [up, down] = memoryLinkPair();
				// `authorize` let only a named session through.
				workers.get(session)!.connect(up, { principal: SERVER, trusted: true }, routing);
				return { link: down, principal: workerPrincipal(session), trusted: true };
			},
		},
		context,
	);
	throwFailed(await server.load([{ name: standInsPlugin.name, facet: served }], context));
	const [toServer, fromPage] = memoryLinkPair();
	server.accept(fromPage, { principal: { kind: "person", person: person.person, name: person.name } }, context);
	// The page's end records and gates what the page sends (`frames.ts`).
	const { link, frames } = recordedLink(toServer);
	host.connect(link, { principal: SERVER }, context);
	const builtIns = await Promise.all(
		(options.builtIns ?? []).map((name) => builtFacet(builtInPlugin(name), "web", WEB_MODULES, context)),
	);
	const components = defineFacet((_host, self) => self.contribute(Components, options.components ?? []));
	throwFailed(
		await host.load(
			[
				{ name: "chord.translations", facet: translationsFacet<PiRoamPrincipal>() },
				{ name: "pi.page", facet: pageFacet(CONNECTED) },
				{ name: "pi.things", facet: thingsPageFacet },
				...builtIns,
				...(options.facets ?? []),
				{ name: standInsPlugin.name, facet: components },
			],
			context,
		),
	);
	return { server, host, frames };
}

/**
 * A worker host for each session a stand-in names (`StandIn.session`) at that session's address, serving those
 * stand-ins, its errors to `onError` and its close in `closers` as it is made (a start that fails closes those made).
 */
async function sessionWorkers(
	standIns: readonly StandIn[],
	calls: StandInCalls,
	onError: (error: HostError) => void,
	closers: Closer[],
	context: Context,
): Promise<ReadonlyMap<SessionId, Host<PiRoamPrincipal>>> {
	const workers = new Map<SessionId, Host<PiRoamPrincipal>>();
	for (const { session } of standIns) {
		if (session === undefined || workers.has(session)) continue;
		const worker = createHost<PiRoamPrincipal>({
			address: Session({ session }),
			principal: workerPrincipal(session),
			principalKey: callerKey,
			onError,
		});
		closers.push((ctx) => worker.close(ctx));
		const facet = defineFacet((serving) => {
			for (const each of standIns) if (each.session === session) each.serve(serving, calls);
		});
		throwFailed(await worker.load([{ name: standInsPlugin.name, facet }], context));
		workers.set(session, worker);
	}
	return workers;
}

/**
 * The page's React root in `dom`'s body, its errors given to `report`: uncaught and caught by a boundary as crashes,
 * recovered as errors alone (React rendered anew).
 */
function pageRoot(dom: JSDOM, report: (error: unknown, crash?: boolean) => void): Root {
	const container = dom.window.document.createElement("div");
	dom.window.document.body.append(container);
	return createRoot(container, {
		onUncaughtError: (error) => report(error, true),
		onCaughtError: (error) => report(error, true),
		onRecoverableError: (error) => report(error),
	});
}

/** The page's history as a test reads it, read live from `recorded`. */
function historyOf(recorded: RecordedWindow): PageStandIns["history"] {
	return {
		get index() {
			return recorded.index;
		},
		get url() {
			return recorded.url;
		},
		urls: () => recorded.urls(),
	};
}

/** The page's connection: connected for its life (the link is in memory). */
const CONNECTED = { now: () => "connected" as const, follow: () => {} };

/** No answer for any call: every method the page calls but the person's own data's is refused. */
const NO_ANSWERS: StandInAnswers = () => undefined;

/**
 * `node` as the page's content: under React's StrictMode, `host`, its `engines` (Markdown's, the code colors'), the
 * page-level command scope (the page's entry's) and the page's holds (the chrome's frame's), mounted anew at each
 * plugin apply's end as the page's entry mounts its root (`RemountAtApplies`). StrictMode renders every component twice
 * and replays each mount (its effects run, clean up and run again), so a write during render, a side effect run twice
 * and an effect that doesn't clean up show in the case; the renders counted stay one per commit (`renders.ts`).
 */
function page(host: Host<PiRoamPrincipal>, engines: PageEngines, node: ReactNode): ReactNode {
	return createElement(
		StrictMode,
		null,
		createElement(
			HostProvider<PiRoamPrincipal>,
			{ host },
			createElement(
				MarkdownEnginesProvider,
				{ engines: engines.markdown },
				createElement(
					CodeTokenizerContext,
					{ value: engines.code },
					createElement(RemountAtApplies, null, createElement(PageCommandScope, null, createElement(Holds), node)),
				),
			),
		),
	);
}

/** Every page hold, as the chrome's frame renders them. */
function Holds(): ReactNode {
	const holds = useRegistry(PageHolds) ?? [];
	return createElement(
		Fragment,
		null,
		holds.map(({ key, component }) => createElement(component, { key })),
	);
}

/** The setters of `model`, the device's (its viewport, its language through `language`) and the page's holds'. */
function behaviorOf(
	model: StandInModel,
	language: { setDevice(preferred: readonly string[]): void },
	failHolds: StandInBehavior["failHolds"],
): StandInBehavior {
	return {
		failHolds,
		setFacts: (row, facts) => model.setFacts(row, facts),
		setMark: (row, mark, value) => model.setMark(row, mark, value),
		setTicks: (row, ticks) => model.setTicks(row, ticks),
		setMakes: (workspace, makes) => model.setMakes(workspace, makes),
		rename: (row, name) => model.rename(row, name),
		setKept: (thing, kept) => model.setKept(thing, kept),
		addChild: (parent, place) => model.addChild(parent, place),
		removeChild: (workspace) => model.removeChild(workspace),
		setThings: (workspace, things) => model.setThings(workspace, things),
		setPeople: (row, people) => model.setPeople(row, people),
		setInvites: (workspace, invites) => model.setInvites(workspace, invites),
		setPiPeople: (people) => model.setPiPeople(people),
		setGroups: (groups) => model.setGroups(groups),
		setArchived: (workspace, archived) => model.setArchived(workspace, archived),
		setRows: (selection, workspace, rows) => model.setRows(selection.name, workspace, rows),
		setPreference: (preference, value) => model.setPreference(preference, value),
		setViewport: (viewport, colorScheme) =>
			MEDIA.set({ viewport, colorScheme: colorScheme ?? MEDIA.state.colorScheme }),
		setLanguage: (preferred) => language.setDevice([preferred]),
	};
}

/**
 * `failHolds` over the page's host `host`: its `hold` wrapped once, throwing for a contract named failing, as a host
 * refusing the hold throws (its params refused, its contract unknown).
 */
function failingHolds(host: Host<PiRoamPrincipal>): StandInBehavior["failHolds"] {
	const failing = new Map<string, string>();
	const hold = host.hold.bind(host);
	Object.assign(host, {
		hold: (...args: Parameters<typeof hold>) => {
			const words = failing.get(args[0].name);
			if (words !== undefined) throw new HoldFailure(words);
			return hold(...args);
		},
	});
	return (Type, words) => {
		if (words === null) failing.delete(Type.name);
		else failing.set(Type.name, words);
	};
}

/** The error a hold `failHolds` fails throws: its words, under a name no page code's error has. */
class HoldFailure extends Error {
	constructor(words: string) {
		super(words);
		this.name = HOLD_FAILURE;
	}
}

/** `HoldFailure`'s name: a `console.error` line holding it (the held store's report of it) is the test's, no error. */
const HOLD_FAILURE = "StandInHoldFailure";

/**
 * Reports every `console.error`, records into `warnings` every line `reportWarning` writes (each an error too
 * unless `allowed` says why not; all still printed), and into `renders` React's renders (`renders.ts`); answers how to
 * stop, which throws naming the warnings not allowed (one written as the page closes too: a component unmounting
 * reports a member it read and never used a microtask after the unmount, after a test's last look at `errors`).
 */
function recording(
	report: (error: unknown) => void,
	warnings: string[],
	allowed: string | undefined,
	renders: Renders,
): (context: Context) => Promise<void> {
	const original = { error: console.error, warn: console.warn };
	console.error = (...args: unknown[]) => {
		// A hold the test failed (`failHolds`) is reported as the held store reports any refused hold: asked for.
		if (args.some((arg) => typeof arg === "string" && arg.includes(HOLD_FAILURE))) return;
		report(args.length === 1 ? args[0] : args);
		original.error(...args);
	};
	console.warn = (...args: unknown[]) => {
		const [line] = args;
		if (typeof line === "string" && WARNING_LINE.test(line)) {
			warnings.push(line);
			if (allowed === undefined) report(line);
		}
		original.warn(...args);
	};
	const stopCounting = listen(renders);
	return async () => {
		// The unmount's checks run a microtask after it (closers before this one unmounted the page).
		await Promise.resolve();
		stopCounting();
		console.error = original.error;
		console.warn = original.warn;
		if (allowed === undefined && warnings.length > 0) throw new Error(`the page warned:\n${warnings.join("\n")}`);
	};
}

/** Runs every closer, the last added first, each also when an earlier one failed; throws what failed. */
async function closeAll(closers: Closer[], context: Context): Promise<void> {
	const failed: unknown[] = [];
	for (const closer of closers.splice(0).reverse()) {
		try {
			await closer(context);
		} catch (error) {
			failed.push(error);
		}
	}
	if (failed.length > 0) throw new AggregateError(failed, "pageStandIns: the page's close failed");
}

/** Throws naming the plugins `report` says failed to load. */
function throwFailed(report: {
	readonly failed: readonly { readonly plugin: string; readonly error: unknown }[];
}): void {
	const [first] = report.failed;
	if (first === undefined) return;
	throw new Error(`pageStandIns: plugins failed to load: ${report.failed.map(({ plugin }) => plugin).join(", ")}`, {
		cause: first.error,
	});
}
