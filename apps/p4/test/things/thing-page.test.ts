// A kind's page side (`thing-page.ts`, target §5, §19) on a host with the things plugin's web facet: a facet's several
// `thingPage` calls go into one contribution to `pi.things.pages` (one entry per kind, its views and Settings holding
// the thing themselves, its make step kept); a second plugin's page entry for a taken kind is reported and the first by
// plugin name keeps it; `pluginTitle` gives each plugin its one heading; the things plugin's own heading, texts and its
// workspace kinds' page entries (`workspacePage`, `pi.things.workspace-pages`) are there; a kind implementing an
// interface takes a page entry as any kind, its views getting its merged contract's reference; a kind registers without
// its look too; a kind's and a workspace kind's page register exactly the views it declares; an interface's group
// heading is its owner's only (`headingOf`), and every plugin's interface-wide views are offered. The view and app
// registries (`views.ts`, `apps.ts`): apps are kept by id in plugin order with the first listed app, and a second app,
// all-workspace, person or group view of one id is reported, the first by plugin name keeping it. In a browser, on the
// hooks probe (`hooks-world.ts`): a kind's view as `thingPage` holds it draws nothing while the thing loads, the
// denial's message when it is denied, the view with the live reference when ready, and stays up (never remounted) while
// the thing loads again after it was live; `useThing` and `useWorkspace` answer loading, then ready with the reference
// (its ticks and info followed live), denied where the person is not, and denied live once taken out. Those cases are
// skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	type FacetSelf,
	type Host,
	type HostError,
	obj,
	type P4Principal,
	Pi,
	type PluginFacet,
	plugin,
	Translations,
	thingsMessages,
	translationsFacet,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { NotesKind, NotesView } from "@earendil-works/p4/v1/notes";
import { BROWSER_SKIP, ids } from "@earendil-works/p4/v1/testing";
import {
	Apps,
	appView,
	groupView,
	headingOf,
	InterfaceHeadings,
	interfaceHeading,
	interfaceViews,
	PluginTitles,
	personView,
	pluginTitle,
	Recommended,
	ThingPages,
	type ThingViewProps,
	thingPage,
	useThing,
	useWorkspace,
	WorkspacePages,
	workspacePage,
	workspaceView,
} from "@earendil-works/p4/v1/web";
import { servePageRegistries } from "../../src/things/page-registries.ts";
import { InterfaceViews } from "../../src/things/thing-page.ts";
import { GroupViews, PersonViews, WorkspaceViews } from "../../src/things/views.ts";
import { closeChecked, type HooksWorld, hooksWorld } from "../hooks-world.ts";
import { BellKind } from "../plugins/hooks-probe/contract.ts";
import { Device, Remote } from "./devices.ts";
import { BY } from "./kind-server.ts";
import { Board, Defaults, TestArea, TestLeaf } from "./kinds.ts";

const testNames = plugin("test");

const title = (key: string) => ({ namespace: "test", key, params: [] });

/** A component standing in for a view (never rendered here). */
const View = () => null;

/** The things plugin's web facet without its components (`web.tsx` imports them; Node loads no `.tsx`). */
const thingsWeb = defineFacet((served, self) => servePageRegistries(served, self));

let host: Host<P4Principal> | undefined;
let errors: HostError[] = [];

afterEach(async () => {
	await host?.close(context);
	host = undefined;
	errors = [];
});

/** A page host with the things plugin's web facet and `more`. */
async function pageHost(more: readonly PluginFacet<P4Principal>[]): Promise<Host<P4Principal>> {
	host = createHost<P4Principal>({ readyTimeout: 2000, onError: (error) => errors.push(error) });
	// The page's kit serves `Translations` (`startPage`); here a test's host does.
	const kit = { name: "chord.kit", facet: translationsFacet<P4Principal>() };
	const loaded = await host.load([kit, { name: "pi.things", facet: thingsWeb }, ...more], context);
	assert.deepEqual(loaded.failed, []);
	return host;
}

describe("a kind's page entry", () => {
	it("collects a facet's kinds into one contribution; views and Settings hold the thing, the make step is kept", async () => {
		const Make = () => null;
		const facet = defineFacet((_host, self) => {
			pluginTitle(self, { plugin: ids.plugin("test-board"), title: title("plugin"), Icon: View });
			thingPage(self, Board, {
				title: title("board"),
				Icon: View,
				views: [
					{ view: ids.view("test.board"), title: title("view"), area: "main", View },
					{ view: ids.view("test.board.full"), title: title("full"), area: "page", View },
				],
				Settings: View,
				Make,
			});
			thingPage(self, Defaults, { title: title("defaults"), Icon: View, views: [] });
		});
		const pages = (await (await pageHost([{ name: "test-board", facet }])).registry(ThingPages, context)).value;
		assert.deepEqual([...pages.keys()].sort(), [Board.name, Defaults.name]);
		const board = pages.get(Board.name)!;
		assert.equal(board.plugin, "test-board");
		assert.deepEqual(
			board.value.views.map(({ view, area }) => [view, area]),
			[
				["test.board", "main"],
				["test.board.full", "page"],
			],
		);
		// The views and Settings are the things layer's holders of the kind's components, which get the reference.
		assert.notEqual(board.value.views[0]!.View, View);
		assert.notEqual(board.value.Settings, undefined);
		assert.equal(board.value.Make, Make);
		assert.deepEqual(errors, []);
	});

	it("takes a kind implementing an interface: its views get its merged contract's reference, typed", async () => {
		const RemoteView = ({ held }: ThingViewProps<typeof Remote>) => {
			// The interface's status and the kind's own address: both typed.
			const status: "ready" | "unavailable" | undefined = held.plain.status?.value;
			const address: string | undefined = held.can.edit?.address.value;
			void [status, address];
			return null;
		};
		const facet = defineFacet((_host, self) =>
			thingPage(self, Remote, {
				title: title("devices"),
				Icon: View,
				views: [{ view: ids.view("test.remote"), title: title("device"), area: "main", View: RemoteView }],
			}),
		);
		const pages = (await (await pageHost([{ name: "test-remote", facet }])).registry(ThingPages, context)).value;
		assert.deepEqual(
			pages.get(Remote.name)?.value.views.map(({ view }) => view),
			["test.remote"],
		);
		assert.deepEqual(errors, []);
	});

	it("registers a kind without its look, with its data and version chain", async () => {
		const facet = defineFacet((_host, self) => thingPage(self, Remote));
		const entry = (await (await pageHost([{ name: "test-remote", facet }])).registry(ThingPages, context)).value.get(
			Remote.name,
		)?.value;
		assert.deepEqual([entry?.info, entry?.title, entry?.views], [Remote.info, undefined, []]);
	});

	it("keeps a taken kind's entry of the first plugin by name and reports the second", async () => {
		const page = (key: string) =>
			defineFacet((_host, self) =>
				thingPage(self, Board, {
					title: title(key),
					Icon: View,
					views: [
						{ view: ids.view("test.board"), title: title("view"), area: "main", View },
						{ view: ids.view("test.board.full"), title: title("full"), area: "page", View },
					],
				}),
			);
		const pages = (
			await (
				await pageHost([
					{ name: "test-b", facet: page("b") },
					{ name: "test-a", facet: page("a") },
				])
			).registry(ThingPages, context)
		).value;
		assert.deepEqual([pages.get(Board.name)?.plugin, pages.get(Board.name)?.value.title?.key], ["test-a", "a"]);
		assert.ok(JSON.stringify(errors).includes("contributed twice"), JSON.stringify(errors));
	});
});

describe("the view and app registries", () => {
	it("keep every view and app by id in plugin order, the first by plugin name for an id and a second of it reported", async () => {
		const Home = () => null;
		const Other = () => null;
		const views = (View: () => null) =>
			defineFacet((_host, self) => {
				appView(self, { app: ids.view("test.home"), title: title("home"), Icon: View, View });
				workspaceView(self, { view: ids.view("test.wide"), title: title("wide"), View });
				personView(self, { view: ids.view("test.person"), title: title("person"), View });
				groupView(self, { view: ids.view("test.group"), title: title("group"), View });
			});
		const launcher = defineFacet((_host, self) => {
			appView(self, { app: ids.view("test.launcher"), title: title("launcher"), Icon: Other, View: Other });
			appView(self, { app: ids.view("test.second"), title: title("second"), Icon: Other, View: Other });
		});
		const page = await pageHost([
			{ name: "test-c", facet: launcher },
			{ name: "test-b", facet: views(Other) },
			{ name: "test-a", facet: views(Home) },
		]);
		const apps = (await page.registry(Apps, context)).value;
		assert.deepEqual(
			[...apps.byId].map(([id, { plugin }]) => [id, plugin]),
			[
				["test.home", "test-a"],
				["test.launcher", "test-c"],
				["test.second", "test-c"],
			],
		);
		assert.equal(apps.byId.get("test.home")?.value.View, Home);
		// The first app by plugin name.
		assert.equal(apps.first?.app, "test.home");
		const firsts = [
			(await page.registry(WorkspaceViews, context)).value.byId,
			(await page.registry(PersonViews, context)).value,
			(await page.registry(GroupViews, context)).value,
		].map((byId) => [...byId.values()].map(({ plugin }) => plugin));
		assert.deepEqual(firsts, [["test-a"], ["test-a"], ["test-a"]]);
		const reported = errors.map((error) => JSON.stringify(error));
		for (const id of ["test.home", "test.wide", "test.person", "test.group"]) {
			assert.equal(reported.filter((each) => each.includes(`\\"${id}\\" is contributed twice`)).length, 1, id);
		}
	});

	// ERNDL-1550: an app not listed is kept, but the switcher, the tiles and home's first app pass it by.
	it("keep an app not listed, home's first app being the first listed one", async () => {
		const Other = () => null;
		const admin = defineFacet((_host, self) => {
			appView(self, { app: ids.view("test.admin"), title: title("home"), Icon: Other, View: Other, listed: false });
		});
		const home = defineFacet((_host, self) => {
			appView(self, { app: ids.view("test.home"), title: title("home"), Icon: Other, View: Other });
		});
		const page = await pageHost([
			{ name: "test-b", facet: home },
			{ name: "test-a", facet: admin },
		]);
		const apps = (await page.registry(Apps, context)).value;
		assert.deepEqual(
			[...apps.byId.values()].map(({ value }) => [value.app, value.listed]),
			[
				["test.admin", false],
				["test.home", true],
			],
		);
		assert.equal(apps.first?.app, "test.home");
	});
});

describe("a kind's declared views (typed parts)", () => {
	it("thingPage registers exactly the declared ids in their order: the types refuse others, and so does the load", async () => {
		const view = <const Id extends string>(id: Id) => ({
			view: ids.view(id),
			title: title(id),
			area: "main" as const,
			View,
		});
		const parts = (views: readonly { readonly view: string }[]) => ({ title: title("board"), Icon: View, views });
		for (const views of [
			[view("test.board")],
			[view("test.board.full"), view("test.board")],
			[view("test.board"), view("test.other")],
		]) {
			// The types refuse each of these too (below); a JavaScript caller or a cast reaches the load's check.
			const facet = defineFacet((_host, self) => {
				thingPage(self, Board, parts(views) as never);
			});
			const tried = createHost<P4Principal>({ readyTimeout: 2000, onError: () => {} });
			try {
				const loaded = await tried.load([{ name: "test-views", facet }], context);
				assert.match(
					String(loaded.failed[0]?.error),
					/test\.board: thingPage's views \[.*\] are not the kind's declared views \[test\.board, test\.board\.full\]/,
				);
			} finally {
				await tried.close(context);
			}
		}
		// Type tests: never run, only checked.
		const _typed = (self: FacetSelf) => {
			const board = view("test.board");
			const full = view("test.board.full");
			const other = view("test.defaults");
			// @ts-expect-error a missing view
			thingPage(self, Board, { ...parts([board]), views: [board] });
			// @ts-expect-error another order
			thingPage(self, Board, { ...parts([]), views: [full, board] });
			// @ts-expect-error a view the kind doesn't declare
			thingPage(self, Defaults, { ...parts([]), views: [other] });
			thingPage(self, Board, { ...parts([]), views: [board, full] });
		};
	});

	it("a view's `read` and `useThing`'s and `useWorkspace`'s take only the kind's state members, typed in `data`", () => {
		// Type tests: never run, only checked.
		const _typed = (self: FacetSelf) => {
			const parts = { title: title("notes"), Icon: View };
			const notes = { view: NotesView, title: title("notes"), area: "main" as const };
			const Reads = ({ held }: ThingViewProps<typeof NotesKind, readonly ["list"]>) => {
				void held.data.list.rows;
				return null;
			};
			thingPage(self, NotesKind, { ...parts, views: [{ ...notes, View: Reads, read: ["list"] }] });
			thingPage(self, NotesKind, { ...parts, views: [{ ...notes, View, read: ["order", "list"] }] });
			// @ts-expect-error a view reading `list` registered without it: its `data` would lack it
			thingPage(self, NotesKind, { ...parts, views: [{ ...notes, View: Reads }] });
			// @ts-expect-error no such member
			thingPage(self, NotesKind, { ...parts, views: [{ ...notes, View, read: ["lists"] }] });
			const held = useThing(NotesKind, ids.workspace("w"), ids.thing("t", NotesKind), ["list"]);
			if (held.kind === "ready") void held.held.data.list.rows;
			// @ts-expect-error a method is no state member
			useThing(NotesKind, ids.workspace("w"), ids.thing("t", NotesKind), ["add"]);
			const workspace = useWorkspace(ids.workspace("w"), ["info", "children"]);
			if (workspace.kind === "ready") void workspace.held.data.children.rows;
			// @ts-expect-error no such member
			useWorkspace(ids.workspace("w"), ["kids"]);
		};
	});
});

describe("a workspace kind's declared views", () => {
	const Declaring = testNames.workspace("declaring", {
		leaf: false,
		make: { atLeast: "editor", for: "people" },
		input: obj({}),
		views: [ids.view("test.own"), ids.view("test.named")],
	});
	const Place = testNames.workspace("plain", {
		leaf: false,
		make: { atLeast: "editor", for: "people" },
		input: obj({}),
	});
	const own = { view: ids.view("test.own"), title: title("own"), View } as const;
	const admin = { view: ids.view("test.named") } as const;

	it("workspacePage registers exactly the declared ids in their order, a named view counting: the load refuses others", async () => {
		for (const [Kind, views] of [
			[Declaring, undefined],
			[Declaring, [own]],
			[Declaring, [admin, own]],
			[Place, [own]],
		] as const) {
			// The types refuse each of these too (below); a JavaScript caller or a cast reaches the load's check.
			const facet = defineFacet((_host, self) => {
				workspacePage(self, Kind, { title: title("kind"), Icon: View, views } as never);
			});
			const tried = createHost<P4Principal>({ readyTimeout: 2000, onError: () => {} });
			try {
				const loaded = await tried.load([{ name: "test-views", facet }], context);
				const declared = Kind === Declaring ? "test\\.own, test\\.named" : "";
				assert.match(
					String(loaded.failed[0]?.error),
					new RegExp(
						`${Kind.name.replace(".", "\\.")}: workspacePage's views \\[.*\\] are not the kind's declared views \\[${declared}\\]`,
					),
				);
			} finally {
				await tried.close(context);
			}
		}
		const facet = defineFacet((_host, self) => {
			workspacePage(self, Declaring, { title: title("kind"), Icon: View, views: [own, admin] });
			workspacePage(self, Place, { title: title("plain"), Icon: View });
		});
		const page = await pageHost([{ name: "test-views", facet }]);
		const entry = (await page.registry(WorkspacePages, context)).value.get(Declaring.name)?.value;
		assert.deepEqual(
			entry?.views.map((view) => (view.kind === "own" ? view.entry.view : `named ${view.view}`)),
			["test.own", "named test.named"],
		);
		// Type tests: never run, only checked.
		const _typed = (self: FacetSelf) => {
			// @ts-expect-error the declared views left out
			workspacePage(self, Declaring, { title: title("kind"), Icon: View });
			// @ts-expect-error a missing view
			workspacePage(self, Declaring, { title: title("kind"), Icon: View, views: [own] });
			// @ts-expect-error another order
			workspacePage(self, Declaring, { title: title("kind"), Icon: View, views: [admin, own] });
			// @ts-expect-error a view the kind doesn't declare
			workspacePage(self, Place, { title: title("plain"), Icon: View, views: [own] });
			workspacePage(self, Place, { title: title("plain"), Icon: View, views: [] });
		};
	});
});

describe("the things plugin's web facet", () => {
	it("gives each plugin its heading, its own texts, and its workspace kinds' page entries", async () => {
		const facet = defineFacet((_host, self) =>
			pluginTitle(self, { plugin: ids.plugin("test-board"), title: title("plugin"), Icon: View }),
		);
		const page = await pageHost([{ name: "test-board", facet }]);
		const titles = (await page.registry(PluginTitles, context)).value;
		assert.deepEqual([...titles].map(([plugin, { title: text }]) => [plugin, text.key]).sort(), [
			["pi.things", "workspaces"],
			["test-board", "plugin"],
		]);
		const workspaceKinds = (await page.registry(WorkspacePages, context)).value;
		assert.deepEqual([...workspaceKinds.keys()].sort(), ["pi.things.pi"]);
		const catalogs = (await page.registry(Translations, context)).value.catalogs;
		assert.ok(catalogs.get("pi.things")?.get("en") !== undefined);
	});

	it("composes Recommended by the place's workspace kind, each facet's array whole, in plugin order", async () => {
		const first = defineFacet((_host, self) =>
			self.contribute(Recommended, [
				{ place: TestArea, kinds: [Board] },
				{ place: Pi, kinds: [Defaults] },
			]),
		);
		const second = defineFacet((_host, self) =>
			self.contribute(Recommended, [{ place: TestArea, kinds: [TestLeaf] }]),
		);
		const page = await pageHost([
			{ name: "test-b", facet: second },
			{ name: "test-a", facet: first },
		]);
		const places = (await page.registry(Recommended, context)).value;
		const kindsAt = (place: string) =>
			places.get(ids.kind(place))?.flatMap((entry) => entry.kinds.map(({ name }) => name));
		assert.deepEqual(kindsAt(TestArea.name), [Board.name, TestLeaf.name]);
		assert.deepEqual(kindsAt("pi.things.pi"), [Defaults.name]);
	});
});

describe("an interface on the page", () => {
	it("takes its group's heading from its owner only, and offers every plugin's interface-wide views", async () => {
		const views = (view: string) => [
			{ view: ids.view(view), title: title(view), area: "main" as const, View: () => null },
		];
		const page = await pageHost([
			{
				name: "test-devices",
				facet: defineFacet((_host, self) => {
					interfaceHeading(self, Device, { title: title("devices"), Icon: View });
					interfaceViews(self, Device, views("test.status"));
				}),
			},
			{
				name: "test-other",
				facet: defineFacet((_host, self) => {
					interfaceHeading(self, Device, { title: title("not-mine"), Icon: View });
					interfaceViews(self, Device, views("test.terminal"));
				}),
			},
		]);
		const headings = (await page.registry(InterfaceHeadings, context)).value;
		// The owner is the plugin the server names for the interface (`ThingKindsView`'s interfaces).
		assert.equal(headingOf(headings, Device.name, "test-devices")?.title.key, "devices");
		assert.equal(headingOf(headings, Device.name, undefined), undefined);
		const offered = (await page.registry(InterfaceViews, context)).value.get(Device.name) ?? [];
		assert.deepEqual(
			offered.map(({ plugin, value }) => [plugin, value.views.map(({ view }) => view)]),
			[
				["test-devices", ["test.status"]],
				["test-other", ["test.terminal"]],
			],
		);
	});
});

describe("a kind's view as thingPage holds it, in a browser", { skip: BROWSER_SKIP }, () => {
	let w: HooksWorld;
	beforeEach(async () => {
		w = await hooksWorld();
	});
	afterEach(() => closeChecked(w));

	/** Opens the bell's view of `bell` seen from `workspace` through `ThingPart`, mounted on a click. */
	async function view(workspace: WorkspaceId, bell: string): Promise<void> {
		await w.probe("view", { w: workspace, t: bell, part: BellKind.name, lazy: "1" });
		await w.shows("[data-mount]");
	}

	it("draws nothing while the thing loads, then the kind's view with the live reference", async () => {
		const bell = await w.bell({ role: "editor" });
		await view(w.team, bell);
		await w.gate(BellKind.name);
		await w.page.browser.click("[data-mount]");
		// The holder asked for the thing (its hold is held back): it is mounted, and draws nothing.
		await w.gated();
		assert.equal(
			await w.value(`document.querySelector("[data-host]").innerHTML`),
			"",
			"nothing drawn while the thing loads",
		);
		await w.release();
		await w.shows(`[data-bell][data-rings="0"]`);
		await w.page.browser.click("[data-ring]");
		await w.shows(`[data-bell][data-rings="1"]`);
		assert.equal(await w.value("hooksProbe.mounts"), 1);
	});

	it("says the denial's message when the thing is denied, and draws no view", async () => {
		// A bell of Pi hidden in Team, for Anna holding Hide there (an Editor): located (`hidden`, let in as if it were
		// shown: her Editor row on the bell), but not available in Team, so its hold there is denied.
		const bell = await w.bell({ workspace: w.pi });
		await w.store(async (store, ctx) => {
			const anna = { kind: "person", person: w.anna } as const;
			await store.setRole(
				{ workspace: w.pi, thing: ids.thing(bell), party: anna, role: "editor", source: BY, by: BY },
				ctx,
			);
			await store.setSwitch(
				{ workspace: w.team, item: { kind: "thing", thing: ids.thing(bell) }, shown: false },
				ctx,
			);
		});
		await view(w.team, bell);
		await w.page.browser.click("[data-mount]");
		await w.shows(`[data-host] p[role="status"]`);
		assert.equal(
			await w.page.browser.text(`[data-host] p[role="status"]`),
			thingsMessages("notGiven"),
			"denied: notGiven's text drawn",
		);
		assert.equal(await w.gone("[data-bell]"), true);
	});

	it("keeps the view up while the thing loads again after it was live (the link dropped)", async () => {
		const bell = await w.bell({ role: "editor" });
		await view(w.team, bell);
		await w.page.browser.click("[data-mount]");
		await w.shows(`[data-bell][data-rings="0"]`);
		// Every change of the host's content: had the view gone, even for one render, `lost` says so.
		await w.value(`void (window.lost = false, new MutationObserver(() => {
			if (document.querySelector("[data-bell]") === null) window.lost = true;
		}).observe(document.querySelector("[data-host]"), { childList: true, subtree: true }))`);
		await w.dropLinks();
		// The page lost its link and linked again, and the view shows.
		await w.page.browser.wait(
			`hooksProbe.connections.length >= 3 && hooksProbe.connections.at(-1) === "connected" && document.querySelector("[data-bell]") !== null`,
		);
		assert.equal(await w.value("window.lost"), false, "the view stayed up while it loaded again");
		// The reference was live, loaded again (states are kept as they change) and is live again.
		await w.page.browser.wait(
			`hooksProbe.states[0] === "current" && hooksProbe.states.length >= 3 && hooksProbe.states.at(-1) === "current"`,
		);
		assert.equal(await w.value("window.lost"), false, "the view stayed up while it loaded again");
		assert.equal(await w.value("hooksProbe.mounts"), 1);
		await w.page.browser.click("[data-ring]");
		await w.shows(`[data-bell][data-rings]:not([data-rings="0"])`);
	});
});

describe("useThing and useWorkspace, in a browser", { skip: BROWSER_SKIP }, () => {
	let w: HooksWorld;
	beforeEach(async () => {
		w = await hooksWorld();
	});
	afterEach(() => closeChecked(w));

	/** Takes Anna out of Team: her row there removed, and her row on `thing` (a row on a thing alone lets her in). */
	const takeOut = (thing?: string) =>
		w.store(async (s, ctx) => {
			const party = { kind: "person", person: w.anna } as const;
			if (thing !== undefined) await s.unsetRole({ workspace: w.team, thing: ids.thing(thing), party }, ctx);
			await s.unsetRole({ workspace: w.team, party }, ctx);
		});

	it("useThing: loading, then ready with its reference, its ticks followed live, denied once taken out", async () => {
		const bell = await w.bell({ role: "editor" });
		await w.probe("thing", { w: w.team, t: bell, lazy: "1" });
		await w.shows("[data-mount]");
		await w.gate(BellKind.name);
		await w.page.browser.click("[data-mount]");
		await w.gated();
		await w.shows(`[data-thing="loading"]`);
		await w.release();
		await w.shows(`[data-thing="ready"][data-hear="true"][data-pull="true"][data-rings="0"]`);
		await w.role(ids.thing(bell), "participant");
		await w.shows(`[data-thing="ready"][data-hear="false"][data-pull="true"]`);
		await w.role(ids.thing(bell), "editor");
		await w.shows(`[data-thing="ready"][data-hear="true"][data-rings="0"]`);
		await takeOut(bell);
		await w.shows(`[data-thing="denied"]`);
	});

	it("useThing: denied for a thing where the person is not", async () => {
		const bell = await w.bell({ workspace: ids.workspace(w.secret) });
		await w.probe("thing", { w: w.secret, t: bell });
		await w.shows(`[data-thing="denied"]`);
	});

	it("useWorkspace: loading, then ready with its info followed live, denied once taken out", async () => {
		await w.probe("workspace", { w: w.team, lazy: "1" });
		await w.shows("[data-mount]");
		await w.gate(w.team);
		await w.page.browser.click("[data-mount]");
		await w.gated();
		await w.shows(`[data-workspace="loading"]`);
		await w.release();
		await w.shows(`[data-workspace="ready"][data-name="Team"]`);
		await w.store((s, ctx) => s.renameWorkspace({ workspace: w.team, name: "Crew" }, ctx));
		await w.shows(`[data-workspace="ready"][data-name="Crew"]`);
		await takeOut();
		await w.shows(`[data-workspace="denied"]`);
	});

	it("useWorkspace: denied for a workspace the person is not in", async () => {
		await w.probe("workspace", { w: w.secret });
		await w.shows(`[data-workspace="denied"]`);
	});
});
