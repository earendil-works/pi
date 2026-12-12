// A page stand-in (`pageStandIns`, `/v1/testing/page`): a plugin's own page components and hooks, unchanged, on a page
// in jsdom, with no server process and no browser. The page is a real Chord host, linked in memory to a stand-in server
// host serving the things layer's objects from a model the test seeds and changes live (`model.ts`, `objects.ts`) and
// the test's own stand-ins (`stand-in.ts`); every hook of `/v1/web` is the real one (the held store, the things layer's
// holds and lists, the route, `navigate` and `redirect` through the page's history owner, the sheets), loaded with the
// base's page facets, the real built-in page facets the test names (built as a Pi builds them), the test's own facets,
// and stand-ins of other plugins' component tokens. The history is a recorded one (`RecordedWindow`): every move the
// page makes is logged with its address, the person's Back and Forward are the test's. Its window is its own
// (`window.ts`), with the viewport and colour scheme the test gives the media queries (`media.ts`). It records the
// methods the page calls, the hosts' errors, React's and every `console.error` (p4's `reportError` among them).

import {
	createHost,
	followActiveLanguage,
	type HostError,
	memoryLinkPair,
	translationsFacet,
} from "@earendil-works/chord";
import { type MarkdownEngines, MarkdownEnginesProvider } from "@earendil-works/elanor-markdown/react";
import {
	type Context,
	defineFacet,
	type Host,
	type JsonValue,
	type P4Principal,
	type PersonId,
	type PluginFacet,
	type Preference,
	Server,
	type ThingOrWorkspaceId,
	type ViewId,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { type ComponentEntry, Components, HostProvider, PageHolds, useRegistry } from "@earendil-works/p4/v1/web";
import { type BoundFunctions, getQueriesForElement, type queries } from "@testing-library/dom";
import { type UserEvent, userEvent } from "@testing-library/user-event";
import type { JSDOM } from "jsdom";
import { createElement, Fragment, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { callerKey, SERVER } from "../../../../app.ts";
import { thingsPageFacet } from "../../../../things/page-registries.ts";
import { Pi } from "../../../../things/workspace.ts";
import { markdownEngines } from "../../../../web/engines.ts";
import { pageFacet } from "../../../../web/page-facet.ts";
import { WEB_MODULES } from "../../../../web/web-modules.ts";
import type { HistoryWindow } from "../../web/page-history.ts";
import { startHistoryOf } from "../../web/route.ts";
import { DESKTOP, type Viewport } from "../browser.ts";
import { builtFacet, builtInPlugin } from "../plugin-facet.ts";
import { ids } from "../test-ids.ts";
import { type StandInAnswers, type StandInCall, StandInCalls } from "./calls.ts";
import { StandInMedia } from "./media.ts";
import {
	type StandInFacts,
	StandInModel,
	type StandInPlace,
	type StandInPreference,
	type StandInSelection,
	type StandInThing,
	type Standing,
} from "./model.ts";
import { type StandInPerson, serveStandIns } from "./objects.ts";
import { type Move, RecordedWindow } from "./recorded-window.ts";
import { listen, type Renders } from "./renders.ts";
import type { StandIn } from "./stand-in.ts";
import { openWindow } from "./window.ts";

/** What a page stand-in starts with (each left out as its doc says). */
export type PageStandInsOptions = {
	/** Who the page is signed in as: by default Anna, no owner. */
	readonly as?: { readonly person: PersonId; readonly name: string; readonly owner?: boolean };
	/** Pi and the places below it, with the person's ticks, facts, marks and things (by default Pi alone). */
	readonly tree?: StandInPlace;
	/** Each Selection's rows under a workspace, in its order. */
	readonly selections?: readonly StandInSelection[];
	/** The person's preferences' values (others answer their defaults). */
	readonly preferences?: readonly StandInPreference[];
	/** The install's default app (by default none). */
	readonly defaultApp?: ViewId | null;
	/** The test's own stand-ins served beside the things layer's: kinds' objects, their lists' rows (`standIn`, …). */
	readonly serve?: readonly StandIn[];
	/** How the page's calls are answered (see `StandInAnswers`; by default none is: every call is refused). */
	readonly answers?: StandInAnswers;
	/** Stand-ins of other plugins' component tokens (`componentOf(SessionFrame, Fake)`). */
	readonly components?: readonly ComponentEntry[];
	/** The plugin's own page facets, by their plugin's name (its folder's: `{ name: "notes", facet: notesWeb }`). */
	readonly facets?: readonly PluginFacet<P4Principal>[];
	/** The built-in plugins whose real page facets load, by folder (`["layout"]`), built as a Pi builds them. */
	readonly builtIns?: readonly string[];
	/** The page's address (a path and query), by default home (`/`). */
	readonly address?: string;
	/** The viewport the media queries answer from (`PHONE`, `DESKTOP`: by default the desktop's). */
	readonly viewport?: Viewport;
	readonly colorScheme?: "light" | "dark";
	/** The device's language (by default English). */
	readonly language?: string;
	/** What `localStorage` holds when the page starts (a stored grid's record). */
	readonly storage?: Readonly<Record<string, string>>;
};

/** The setters that change what the page's server shows, live (`StandInModel`'s), and the device's. */
export type StandInBehavior = {
	setFacts(row: ThingOrWorkspaceId, facts: StandInFacts): void;
	setMark(row: ThingOrWorkspaceId, mark: string, value: boolean | number | string): void;
	/** How the person stands at a place (`"none"`: denied), or their ticks on a thing (`[]`: not let in). */
	setTicks(row: ThingOrWorkspaceId, ticks: Standing | readonly string[]): void;
	rename(row: ThingOrWorkspaceId, name: string): void;
	addChild(parent: WorkspaceId, place: StandInPlace): void;
	removeChild(workspace: WorkspaceId): void;
	setThings(workspace: WorkspaceId, things: readonly StandInThing[]): void;
	/** A Selection's rows under a workspace, in its order (a row left out: aged out). */
	setRows(selection: { readonly name: string }, workspace: WorkspaceId, rows: readonly ThingOrWorkspaceId[]): void;
	setPreference(preference: Preference, value: JsonValue): void;
	/** The viewport (its media queries tell the page when they cross), and the colour scheme. */
	setViewport(viewport: Viewport, colorScheme?: "light" | "dark"): void;
	setLanguage(language: string): void;
};

/** A page stand-in (see the file's head). */
export type PageStandIns = {
	/** The page's host (what `HostProvider` gives its components) and the stand-in server's. */
	readonly host: Host<P4Principal>;
	readonly server: Host<P4Principal>;
	/** Renders `node` as the page's content: under the page's host, its Markdown engines and its page holds. */
	render(node: ReactNode): void;
	/** Testing Library's queries over the page's document. */
	readonly screen: BoundFunctions<typeof queries>;
	/** A person's input on the page (Testing Library's `user-event`). */
	readonly user: UserEvent;
	readonly behavior: StandInBehavior;
	/** The moves the page made (`push`, `replace`, `traverse`, each with its address) and the calls it made. */
	readonly log: { readonly moves: readonly Move[]; readonly calls: readonly StandInCall[] };
	/** The page's history now: its entries' addresses, the current one's place among them. */
	readonly history: { readonly index: number; readonly url: string; urls(): readonly string[] };
	/** The hosts' errors, React's, every `console.error` and the language's reports, in order. */
	readonly errors: readonly unknown[];
	/**
	 * The renders of the components named `name` (a function's name; a `memo`'s, its inner function's) since the last
	 * read: each render's key (`null` without one), in the order React rendered them.
	 */
	rendered(name: string): readonly (string | null)[];
	/** The person's Back and Forward. */
	back(): void;
	forward(): void;
	/** Unmounts the page, then closes its hosts and its window. */
	close(context: Context): Promise<void>;
};

/**
 * The media queries of the process: one, as the page's own narrow query is one per process
 * (`src/api/v1/web/viewport.ts`); each page stand-in sets what it answers from.
 */
const MEDIA = new StandInMedia({ viewport: DESKTOP, colorScheme: "light" });

/** A page stand-in (see the file's head), at `options.address`, its server seeded from `options`. */
export async function pageStandIns(options: PageStandInsOptions, context: Context): Promise<PageStandIns> {
	const errors: unknown[] = [];
	const renders: Renders = new Map();
	const stopRecording = recording(errors, renders);
	MEDIA.set({ viewport: options.viewport ?? DESKTOP, colorScheme: options.colorScheme ?? "light" });
	const { dom, recorded } = pageWindow(options.address ?? "/", options.storage ?? {});
	const person: StandInPerson = {
		person: options.as?.person ?? ids.person("anna"),
		name: options.as?.name ?? "Anna",
		owner: options.as?.owner ?? false,
	};
	const model = new StandInModel(
		options.tree ?? { workspace: ids.workspace("pi"), kind: Pi.name, name: "Root" },
		options.selections ?? [],
		options.preferences ?? [],
		options.defaultApp ?? null,
	);
	const calls = new StandInCalls(options.answers ?? NO_ANSWERS);
	const onError = (error: HostError) => void errors.push(error);
	const server = createHost<P4Principal>({ address: Server(), principal: SERVER, principalKey: callerKey, onError });
	const host = createHost<P4Principal>({ principalKey: callerKey, onError });
	try {
		await loadHosts(server, host, options, { model, person, calls }, context);
		const language = await followActiveLanguage<P4Principal>(
			host,
			[options.language ?? "en"],
			() => {},
			(report) => void errors.push(report),
			context,
		);
		const root = pageRoot(dom, errors);
		// One set of engines for the page's life, as the page's entry makes it.
		const engines = markdownEngines();
		return {
			host,
			server,
			render: (node) => root.render(page(host, engines, node)),
			screen: getQueriesForElement(dom.window.document.body),
			user: userEvent.setup({ document: dom.window.document }),
			behavior: behaviorOf(model, language),
			log: { moves: recorded.moves, calls: calls.log },
			history: historyOf(recorded),
			errors,
			rendered: (name) => {
				const keys = renders.get(name) ?? [];
				renders.delete(name);
				return keys;
			},
			back: () => recorded.traverse(-1),
			forward: () => recorded.traverse(1),
			close: async (ctx) => {
				root.unmount();
				language.stop();
				await closeAll(server, host, dom, stopRecording, ctx);
			},
		};
	} catch (error) {
		await closeAll(server, host, dom, stopRecording, context);
		throw error;
	}
}

/** What the stand-in server serves from: the model, the person signed in, the calls' log. */
type Served = { readonly model: StandInModel; readonly person: StandInPerson; readonly calls: StandInCalls };

/**
 * The page's window at `address` (`window.ts`), its history recorded (`RecordedWindow`, its landings moving the window's
 * address) and started as the page's entry starts it, its `localStorage` holding `storage`.
 */
function pageWindow(
	address: string,
	storage: Readonly<Record<string, string>>,
): { readonly dom: JSDOM; readonly recorded: RecordedWindow } {
	const opened: { dom?: JSDOM } = {};
	const recorded = new RecordedWindow([{ url: address }], 0, null, (url) =>
		opened.dom?.reconfigure({ url: new URL(url, opened.dom.window.location.origin).href }),
	);
	const dom = openWindow(address, {
		history: recorded.history,
		navigation: recorded.navigation,
		matchMedia: MEDIA.matchMedia,
	});
	opened.dom = dom;
	for (const [key, value] of Object.entries(storage)) dom.window.localStorage.setItem(key, value);
	// The page's start, as its entry makes it: the sheets' coordinator, the entry keyed (`useScreenId`). The window is
	// jsdom's with the recorded history and navigation: what the history owner reads of a browser's.
	startHistoryOf(dom.window as unknown as HistoryWindow);
	return { dom, recorded };
}

/**
 * Loads the stand-in server (the things layer's objects and the test's own, `served`) and the page's host linked to it
 * as the person, with the base's page facets, the built-ins' real page facets, the test's facets and its component
 * stand-ins; throws naming the plugins that failed to load.
 */
async function loadHosts(
	server: Host<P4Principal>,
	host: Host<P4Principal>,
	options: PageStandInsOptions,
	{ model, person, calls }: Served,
	context: Context,
): Promise<void> {
	const served = defineFacet((serving) => {
		serveStandIns(serving, model, person, calls);
		for (const standIn of options.serve ?? []) standIn.serve(serving, model, calls);
	});
	throwFailed(await server.load([{ name: "pi.test-stand-ins", facet: served }], context));
	const [toServer, fromPage] = memoryLinkPair();
	server.accept(fromPage, { principal: { kind: "person", person: person.person, name: person.name } }, context);
	host.connect(toServer, { principal: SERVER }, context);
	const builtIns = await Promise.all(
		(options.builtIns ?? []).map((name) => builtFacet(builtInPlugin(name), "web", WEB_MODULES, context)),
	);
	const components = defineFacet((_host, self) => self.contribute(Components, options.components ?? []));
	throwFailed(
		await host.load(
			[
				{ name: "chord.translations", facet: translationsFacet<P4Principal>() },
				{ name: "pi.page", facet: pageFacet(CONNECTED) },
				{ name: "pi.things", facet: thingsPageFacet },
				...builtIns,
				...(options.facets ?? []),
				{ name: "pi.test-stand-ins", facet: components },
			],
			context,
		),
	);
}

/** The page's React root in `dom`'s body, its errors (uncaught, caught by a boundary, recovered) pushed to `errors`. */
function pageRoot(dom: JSDOM, errors: unknown[]): Root {
	const container = dom.window.document.createElement("div");
	dom.window.document.body.append(container);
	return createRoot(container, {
		onUncaughtError: (error) => void errors.push(error),
		onCaughtError: (error) => void errors.push(error),
		onRecoverableError: (error) => void errors.push(error),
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

/** `node` as the page's content: under `host`, its Markdown `engines` and the page's holds (the chrome's frame's). */
function page(host: Host<P4Principal>, engines: MarkdownEngines, node: ReactNode): ReactNode {
	return createElement(
		HostProvider<P4Principal>,
		{ host },
		createElement(MarkdownEnginesProvider, { engines }, createElement(Holds), node),
	);
}

/** Every page hold, as the chrome's frame renders them. */
function Holds(): ReactNode {
	const holds = useRegistry(PageHolds) ?? [];
	return createElement(
		Fragment,
		null,
		holds.map(({ key, Hold }) => createElement(Hold, { key })),
	);
}

/** The setters of `model`, and the device's (its viewport, its language through `language`). */
function behaviorOf(model: StandInModel, language: { setDevice(preferred: readonly string[]): void }): StandInBehavior {
	return {
		setFacts: (row, facts) => model.setFacts(row, facts),
		setMark: (row, mark, value) => model.setMark(row, mark, value),
		setTicks: (row, ticks) => model.setTicks(row, ticks),
		rename: (row, name) => model.rename(row, name),
		addChild: (parent, place) => model.addChild(parent, place),
		removeChild: (workspace) => model.removeChild(workspace),
		setThings: (workspace, things) => model.setThings(workspace, things),
		setRows: (selection, workspace, rows) => model.setRows(selection.name, workspace, rows),
		setPreference: (preference, value) => model.setPreference(preference, value),
		setViewport: (viewport, colorScheme) =>
			MEDIA.set({ viewport, colorScheme: colorScheme ?? MEDIA.state.colorScheme }),
		setLanguage: (preferred) => language.setDevice([preferred]),
	};
}

/**
 * Records into `errors` every `console.error` (still printed) and into `renders` React's renders (`renders.ts`); answers
 * how to stop.
 */
function recording(errors: unknown[], renders: Renders): () => void {
	const original = console.error;
	console.error = (...args: unknown[]) => {
		errors.push(args.length === 1 ? args[0] : args);
		original(...args);
	};
	const stopCounting = listen(renders);
	return () => {
		stopCounting();
		console.error = original;
	};
}

/** Closes the page's host, then the server's, then the window, and stops recording, also when a close throws. */
async function closeAll(
	server: Host<P4Principal>,
	host: Host<P4Principal>,
	dom: JSDOM,
	stopRecording: () => void,
	context: Context,
): Promise<void> {
	try {
		await host.close(context);
		await server.close(context);
		dom.window.close();
	} finally {
		stopRecording();
	}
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
