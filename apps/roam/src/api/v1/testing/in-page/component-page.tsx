// A component test's page (`componentPage`), in the browser: the page the test file runs in, with a page host of the
// case's own linked to the real server as a person of the case's own, every page facet it names loaded as a Pi's page
// loads them, and the component rendered under what the page's entry puts around it. The document is the case's alone
// (`stage.ts`): what closes at its end does so for what it reports as it closes.

import "../../../../web/page.css";
import builtInFacets from "pi-roam-test:built-ins";
import ownFacets from "pi-roam-test:own";
import {
	createHost,
	followActiveLanguage,
	type HostError,
	translationsFacet,
	webSocketLink,
} from "@earendil-works/chord";
import { HostProvider } from "@earendil-works/chord/react";
import { MarkdownEnginesProvider } from "@earendil-works/elanor-markdown/react";
import { CSPProvider } from "@earendil-works/elanor-react";
import {
	type AnyKind,
	BACKGROUND_CONTEXT,
	defineFacet,
	type Host,
	type IdOf,
	type PersonId,
	type PiRoamPrincipal,
	type PluginFacet,
	type PluginName,
	type Rung,
	type ThingId,
	type ViewId,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { navigate, PageView, usePageView, useRegistry } from "@earendil-works/pi-roam/v1/web";
import { type ComponentEntry, PageHolds } from "@earendil-works/pi-roam/v1/web/kit";
import { type BoundFunctions, getQueriesForElement, type queries, waitFor } from "@testing-library/dom";
import { type ReactNode, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { callerKey, LINK_PROTOCOL, SERVER, TOKEN_PROTOCOL } from "../../../../app.ts";
import { thingsPageFacet } from "../../../../things/page-registries.ts";
import { pageEngines } from "../../../../web/engines.ts";
import { pageFacet } from "../../../../web/page-facet.ts";
import { CodeTokenizerContext } from "../../web/code-colors.ts";
import { PageCommandScope } from "../../web/command-scope.ts";
import { Components } from "../../web/component-tokens.ts";
import { heldStoreOf } from "../../web/held-store.ts";
import { RemountAtApplies } from "../../web/remount.ts";
import { startPageHistory, targetPath } from "../../web/route.ts";
import type { Viewport } from "../browser.ts";
import { recordedLink, type StandInFrames } from "../page/frames.ts";
import { listen, type Renders } from "../page/renders.ts";
import type { TestThings } from "../things-store.ts";
import { callNode } from "./node-bridge.ts";
import { callsOf, type PageCalls } from "./page-calls.ts";
import { expectReports, lineOf, onCaseEnd, ownPlugins, reportCrash, reports } from "./page-tests.ts";
import { setWaitsUp } from "./page-waits.ts";
import { type User, user } from "./user.ts";

setWaitsUp();

export type Move = { readonly kind: "push" | "replace" | "traverse"; readonly to: string };

/** The case's world on the server, made for it: a workspace Team below Pi and the person the page is signed in as. */
export type CaseWorld = {
	readonly pi: WorkspaceId;
	readonly team: WorkspaceId;
	readonly person: PersonId;
	readonly name: string;
};

export type ComponentPageOptions = {
	/** Who the page is: the owner, a person with that role in Team (an Editor by default), or in nothing. */
	readonly as?: "owner" | "admin" | "editor" | "participant" | "viewer" | "outsider";
	/** Where the page is: a path and query, or made of what the case seeds in its world; `/` by default. */
	readonly address?: string | ((world: CaseWorld, things: Remote<TestThings>) => string | Promise<string>);
	readonly viewport?: Viewport;
	readonly colorScheme?: "light" | "dark";
	/** The device's language, English by default. */
	readonly language?: string;
	/** The built-in plugins whose page facets load; every one by default, as on a Pi's page. */
	readonly builtIns?: readonly string[];
	/** The test's own page facets. */
	readonly facets?: readonly PluginFacet<PiRoamPrincipal>[];
	/** Components in the place of tokens, as a plugin contributes them (`componentOf(Token, Own)`). */
	readonly components?: readonly ComponentEntry[];
	/** Why the case makes the page report errors on purpose: without it, one fails the case as its page closes. */
	readonly expectErrors?: string;
};

export type ComponentPage = CaseWorld & {
	readonly host: Host<PiRoamPrincipal>;
	/** The real server's things layer, as server code (`thingsStore`). */
	readonly things: Remote<TestThings>;
	/** Makes a thing of `Kind` in Team, by the server; answers its id. */
	make<K extends AnyKind>(Kind: K, options?: { readonly name?: string; readonly input?: object }): Promise<IdOf<K>>;
	/** Opens `thing`'s address (in its view `view`) and draws it as the page's frame does. */
	show(thing: ThingId, view?: ViewId): void;
	/** Draws `node`. */
	render(node: ReactNode): void;
	/**
	 * Waits until the page has all it asked the server for, and has drawn it. A real server answers in parts: wait so
	 * before saying what the page doesn't show, and before a press on what a later part would move.
	 */
	loaded(): Promise<void>;
	readonly screen: BoundFunctions<typeof queries>;
	readonly user: User;
	readonly moves: readonly Move[];
	/** The calls the page makes on the server's objects, and the next one held back or refused (it has to come). */
	readonly calls: PageCalls;
	readonly frames: StandInFrames;
	readonly errors: readonly unknown[];
	rendered(name: string): readonly (string | null)[];
	setViewport(viewport: Viewport): Promise<void>;
	/** Collects the page's garbage: after it, a `WeakRef` to what nothing holds is empty. React holds its last render. */
	collectGarbage(): Promise<void>;
	/** Changes the device's language, live. */
	setLanguage(language: string): void;
	/** Gives the page's person role `role` in Team, live: what they may do there from then on. */
	setRole(role: Rung | "none"): Promise<void>;
};

/** `T`'s methods as the page calls them in the test process: without the context, their values plain. */
export type Remote<T> = {
	readonly [K in keyof T as T[K] extends (...args: never[]) => Promise<unknown> ? K : never]: T[K] extends (
		...args: [...infer A, context: never]
	) => Promise<infer R>
		? (...args: A) => Promise<R>
		: T[K] extends (...args: infer A) => Promise<infer R>
			? (...args: DropLast<A>) => Promise<R>
			: never;
};
type DropLast<A extends unknown[]> = A extends [...infer Rest, unknown] ? Rest : never;

/** The server's things layer, in the test process. */
const things = new Proxy({} as Remote<TestThings>, {
	get:
		(_target, method) =>
		(...args: unknown[]) =>
			callNode("things", String(method), ...args),
});

/** What the case's page acquired, let go of in reverse, each also when one before it failed. */
class Closers {
	readonly #steps: (() => unknown)[] = [];
	add(step: () => unknown): void {
		this.#steps.push(step);
	}
	async close(): Promise<unknown[]> {
		const failed: unknown[] = [];
		for (const step of this.#steps.splice(0).reverse())
			try {
				await step();
			} catch (error) {
				failed.push(error);
			}
		return failed;
	}
}

let open: { close(): Promise<void> } | undefined;
let opened = false;

/**
 * The case's page: one a case, as what its document reports, and whether that is expected, is that page's. It closes as
 * the case ends, and what it reported fails the case, unless `expectErrors` says why it does.
 */
export async function componentPage(options: ComponentPageOptions = {}): Promise<ComponentPage> {
	if (opened) throw new Error("componentPage: a case has one page: make another case, or render() something else");
	opened = true;
	if (options.expectErrors !== undefined) expectReports();
	const closers = new Closers();
	open = {
		close: async () => {
			const failed = await closers.close();
			if (failed.length > 0)
				throw new AggregateError(failed, `closing the case's page:\n${failed.map(lineOf).join("\n")}`);
		},
	};
	return started(options, closers);
}

/** Closes the case's page, if one is open; one that failed to start too. Each case's closes at its end. */
export async function closePage(): Promise<void> {
	const last = open;
	open = undefined;
	await last?.close();
}

onCaseEnd(closePage);

/** The page `options` ask for, what it acquires let go of by `closers`. */
async function started(options: ComponentPageOptions, closers: Closers): Promise<ComponentPage> {
	const report = (error: unknown) => void reports.push(error);
	const { token, ...world } = await callNode<CaseWorld & { readonly token: string }>("open", {
		as: options.as ?? "editor",
		viewport: options.viewport ?? null,
		colorScheme: options.colorScheme ?? "light",
	});
	const renders: Renders = new Map();
	closers.add(listen(renders));
	const address =
		typeof options.address === "function" ? await options.address(world, things) : (options.address ?? "/");
	// The page's one entry, as a tab opened there has it.
	history.replaceState(null, "", address);
	startPageHistory();
	const moves: Move[] = [];
	closers.add(recordMoves(moves));
	const host = createHost<PiRoamPrincipal>({ principalKey: callerKey, onError: (error: HostError) => report(error) });
	closers.add(() => host.close(BACKGROUND_CONTEXT));
	const socket = new WebSocket(`${location.origin.replace(/^http/, "ws")}/chord`, [
		LINK_PROTOCOL,
		`${TOKEN_PROTOCOL}${token}`,
	]);
	const { link, frames } = recordedLink(webSocketLink(socket));
	host.connect(link, { principal: SERVER }, BACKGROUND_CONTEXT);
	const { calls, unanswered, checkUsed } = callsOf(host);
	closers.add(checkUsed);
	const names = options.builtIns ?? Object.keys(builtInFacets);
	const builtIns = await Promise.all(
		names.map(async (name) => ({ name, facet: (await builtInFacets[name]!()).default })),
	);
	// The plugin the test is in, as its page has it.
	const own = await Promise.all(
		ownPlugins
			.flatMap((folder) => ownFacets[folder] ?? [])
			.map(async (load, at) => ({ name: `own-${at}`, facet: (await load()).default })),
	);
	const { failed } = await host.load(
		[
			{ name: "chord.translations", facet: translationsFacet<PiRoamPrincipal>() },
			{ name: "pi.page", facet: pageFacet({ now: () => "connected", follow: () => {} }) },
			{ name: "pi.things", facet: thingsPageFacet },
			...builtIns,
			...own,
			...(options.facets ?? []),
			{
				name: "pi.testing.components",
				facet: defineFacet((_host, self) => self.contribute(Components, options.components ?? [])),
			},
		],
		BACKGROUND_CONTEXT,
	);
	if (failed.length > 0)
		throw new Error(`plugins failed to load: ${failed.map(({ plugin }) => plugin).join(", ")}`, {
			cause: failed[0]!.error,
		});
	const language = await followActiveLanguage(host, [options.language ?? "en"], () => {}, report, BACKGROUND_CONTEXT);
	closers.add(() => language.stop());
	const container = document.createElement("div");
	container.id = "root";
	document.body.append(container);
	const root = createRoot(container, {
		onUncaughtError: reportCrash,
		onCaughtError: reportCrash,
		onRecoverableError: report,
	});
	closers.add(() => {
		root.unmount();
		heldStoreOf(host).drain();
		container.remove();
	});
	return {
		...world,
		host,
		things,
		make: async (Kind, { name = "Thing", input = {} } = {}) =>
			(await things.make({ kind: Kind.name, workspace: world.team, name, input, by: BY })) as never,
		show: (thing, view) => {
			navigate(
				targetPath(
					[world.pi, world.team],
					{ kind: "thing", workspace: world.team, thing },
					view === undefined ? undefined : { kind: "view", view },
				),
			);
			root.render(around(host, <Shown />));
		},
		render: (node) => root.render(around(host, node)),
		loaded: async () => {
			// What one answer draws may ask for more, by an effect after the frame that shows it.
			for (let idle = 0; idle < 2; idle++) {
				await waitFor(() => assertAnswered(unanswered()), { interval: 10 });
				await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve)));
				if (unanswered().length > 0) idle = -1;
			}
		},
		screen: getQueriesForElement(document.body),
		user,
		moves,
		calls,
		frames,
		errors: reports,
		rendered: (name) => {
			const keys = renders.get(name) ?? [];
			renders.delete(name);
			return keys;
		},
		setViewport: (viewport) => callNode("viewport", viewport),
		collectGarbage: async () => {
			// A frame drawn first: the browser holds what its last one read.
			for (let turn = 0; turn < 2; turn++) {
				await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve)));
				await callNode("garbage");
			}
		},
		setLanguage: (preferred) => language.setDevice([preferred]),
		setRole: async (role) => {
			const party = { kind: "person", person: world.person } as const;
			await things.setRole({ workspace: world.team, party, role, source: BY, by: BY });
		},
	};
}

function assertAnswered(left: readonly string[]): void {
	if (left.length > 0) throw new Error(`the page still loads ${left.join(", ")}`);
}

/** What the server's writes for a case are by. */
const BY = { kind: "plugin", plugin: "pi.testing" as PluginName } as const;

/** What the page's address shows, as the page's frame draws it. */
function Shown(): ReactNode {
	return <PageView current page={usePageView()} />;
}

const ENGINES = pageEngines();

/** `node` under what the page's entry puts around the page (`page.tsx`), in StrictMode. */
function around(host: Host<PiRoamPrincipal>, node: ReactNode): ReactNode {
	return (
		<StrictMode>
			<CSPProvider disableStyleElements>
				<MarkdownEnginesProvider engines={ENGINES.markdown}>
					<CodeTokenizerContext value={ENGINES.code}>
						<HostProvider host={host}>
							<RemountAtApplies>
								<PageCommandScope>
									<Holds />
									{node}
								</PageCommandScope>
							</RemountAtApplies>
						</HostProvider>
					</CodeTokenizerContext>
				</MarkdownEnginesProvider>
			</CSPProvider>
		</StrictMode>
	);
}

function Holds(): ReactNode {
	return (useRegistry(PageHolds) ?? []).map(({ key, component: Hold }) => <Hold key={key} />);
}

/** Records the page's own moves in `moves` until the answered stop. */
function recordMoves(moves: Move[]): () => void {
	const { pushState, replaceState } = history;
	const here = (url: string | URL | null | undefined) => {
		const at = new URL(url ?? location.href, location.href);
		return at.pathname + at.search;
	};
	history.pushState = function (state, unused, url) {
		moves.push({ kind: "push", to: here(url) });
		pushState.call(this, state, unused, url);
	};
	history.replaceState = function (state, unused, url) {
		moves.push({ kind: "replace", to: here(url) });
		replaceState.call(this, state, unused, url);
	};
	const { traverseTo } = navigation;
	navigation.traverseTo = function (key, options) {
		moves.push({ kind: "traverse", to: here(navigation.entries().find((entry) => entry.key === key)?.url) });
		return traverseTo.call(this, key, options);
	};
	return () => {
		// The prototypes' own again.
		delete (history as Partial<History>).pushState;
		delete (history as Partial<History>).replaceState;
		delete (navigation as Partial<Navigation>).traverseTo;
	};
}
