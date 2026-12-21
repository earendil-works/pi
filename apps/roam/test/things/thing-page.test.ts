// A kind's page side (`thing-page.ts`, target §5, §19) on a host with the things plugin's web facet: a facet's several
// `thingPage` calls go into one contribution to `pi.things.pages` (one entry per kind, its views and Settings holding
// the thing themselves, its make step kept); a second plugin's page entry for a taken kind is reported and the first by
// plugin name keeps it; other languages' plugin texts (`PluginTexts`) compose by canonical locale and name, the first
// by plugin winning; the things plugin's own texts and its workspace kinds' page entries (`workspacePage`,
// `pi.things.workspace-pages`) are there; a kind implementing an interface takes a page entry as any kind, its views
// getting its merged contract's reference; a kind registers without its look too; a kind's and a workspace kind's page
// register the views they are given, in that order (a kind declares none); an interface's group heading is its owner's
// only (`headingOf`). The view and app registries (`views.ts`, `apps.ts`): apps are kept by id in plugin order with the
// first listed app, and a second app, all-workspace, person or group view of one id is reported, the first by plugin
// name keeping it. In a browser, on the hooks probe (`hooks-world.ts`): a kind's view as `thingPage` holds it draws
// nothing while the thing loads, "Not available" when it is denied, the view with the live reference when ready, and
// stays up (never remounted) while the thing loads again after it was live; `useThing` and `useWorkspace` answer
// loading, then ready with the reference (its ticks and info followed live), unavailable where the person is not, and
// unavailable live once taken out. Those cases are skipped without `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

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
	Pi,
	type PiRoamPrincipal,
	type PluginFacet,
	plugin,
	Translations,
	translationsFacet,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { BROWSER_SKIP, ids } from "@earendil-works/pi-roam/v1/testing";
import {
	type AppProps,
	Apps,
	appView,
	groupView,
	interfaceHeading,
	type PersonViewProps,
	PluginTexts,
	type PluginTextsEntry,
	personView,
	Recommended,
	type RouteShape,
	type ThingSettingsProps,
	type ThingViewProps,
	thingPage,
	useHostedRoute,
	useRegistry,
	useThing,
	useWorkspace,
	type WorkspaceViewProps,
	workspacePage,
	workspaceView,
} from "@earendil-works/pi-roam/v1/web";
import {
	headingOf,
	InterfaceHeadings,
	pluginIcon,
	ThingPages,
	WorkspacePages,
} from "@earendil-works/pi-roam/v1/web/kit";
import { PLUGIN_ICONS } from "../../src/plugin-manifest.ts";
import { servePageRegistries } from "../../src/things/page-registries.ts";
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

let host: Host<PiRoamPrincipal> | undefined;
let errors: HostError[] = [];

afterEach(async () => {
	await host?.close(context);
	host = undefined;
	errors = [];
});

/** A page host with the things plugin's web facet and `more`. */
async function pageHost(more: readonly PluginFacet<PiRoamPrincipal>[]): Promise<Host<PiRoamPrincipal>> {
	host = createHost<PiRoamPrincipal>({ readyTimeout: 2000, onError: (error) => errors.push(error) });
	// The page's kit serves `Translations` (`startPage`); here a test's host does.
	const kit = { name: "chord.kit", facet: translationsFacet<PiRoamPrincipal>() };
	const loaded = await host.load([kit, { name: "pi.things", facet: thingsWeb }, ...more], context);
	assert.deepEqual(loaded.failed, []);
	return host;
}

describe("a kind's page entry", () => {
	it("collects a facet's kinds into one contribution; views and Settings hold the thing, the make step is kept", async () => {
		const Make = () => null;
		const facet = defineFacet((_host, self) => {
			thingPage(self, Board, {
				title: title("board"),
				icon: View,
				views: [
					{ id: ids.view("test.board"), title: title("view"), area: "main", component: View },
					{ id: ids.view("test.board.full"), title: title("full"), area: "page", component: View },
				],
				settings: { component: View },
				make: { component: Make },
			});
			thingPage(self, Defaults, { title: title("defaults"), icon: View, views: [], configuration: true });
		});
		const pages = (await (await pageHost([{ name: "test-board", facet }])).registry(ThingPages, context)).value;
		assert.deepEqual([...pages.keys()].sort(), [Board.name, Defaults.name]);
		// Configuration only where the registration says so: Board, left out, is content.
		assert.deepEqual(
			[pages.get(Board.name)?.value.configuration, pages.get(Defaults.name)?.value.configuration],
			[false, true],
		);
		const board = pages.get(Board.name)!;
		assert.equal(board.plugin, "test-board");
		assert.deepEqual(
			board.value.views.map(({ id, area }) => [id, area]),
			[
				["test.board", "main"],
				["test.board.full", "page"],
			],
		);
		// The views and Settings are the things layer's holders of the kind's components, which get the reference.
		assert.notEqual(board.value.views[0]!.component, View);
		assert.notEqual(board.value.settings, undefined);
		assert.equal(board.value.make, Make);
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
				icon: View,
				views: [{ id: ids.view("test.remote"), title: title("device"), area: "main", component: RemoteView }],
			}),
		);
		const pages = (await (await pageHost([{ name: "test-remote", facet }])).registry(ThingPages, context)).value;
		assert.deepEqual(
			pages.get(Remote.name)?.value.views.map(({ id }) => id),
			["test.remote"],
		);
		assert.deepEqual(errors, []);
	});

	it("registers a kind without its look, with its data and version chain, as content", async () => {
		const facet = defineFacet((_host, self) => thingPage(self, Remote));
		const entry = (await (await pageHost([{ name: "test-remote", facet }])).registry(ThingPages, context)).value.get(
			Remote.name,
		)?.value;
		assert.deepEqual(
			[entry?.info, entry?.title, entry?.views, entry?.configuration],
			[Remote.info, undefined, [], false],
		);
	});

	it("keeps a taken kind's entry of the first plugin by name and reports the second", async () => {
		const page = (key: string) =>
			defineFacet((_host, self) =>
				thingPage(self, Board, {
					title: title(key),
					icon: View,
					views: [
						{ id: ids.view("test.board"), title: title("view"), area: "main", component: View },
						{ id: ids.view("test.board.full"), title: title("full"), area: "page", component: View },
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
				appView(self, { id: ids.view("test.home"), title: title("home"), icon: View, component: View });
				workspaceView(self, { id: ids.view("test.wide"), title: title("wide"), component: View });
				personView(self, { id: ids.view("test.person"), title: title("person"), component: View });
				groupView(self, { id: ids.view("test.group"), title: title("group"), component: View });
			});
		const launcher = defineFacet((_host, self) => {
			appView(self, { id: ids.view("test.launcher"), title: title("launcher"), icon: Other, component: Other });
			appView(self, { id: ids.view("test.second"), title: title("second"), icon: Other, component: Other });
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
		assert.equal(apps.byId.get("test.home")?.value.icon, Home);
		// The first app by plugin name.
		assert.equal(apps.first?.id, "test.home");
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
			appView(self, {
				id: ids.view("test.admin"),
				title: title("home"),
				icon: Other,
				component: Other,
				listed: false,
			});
		});
		const home = defineFacet((_host, self) => {
			appView(self, { id: ids.view("test.home"), title: title("home"), icon: Other, component: Other });
		});
		const page = await pageHost([
			{ name: "test-b", facet: home },
			{ name: "test-a", facet: admin },
		]);
		const apps = (await page.registry(Apps, context)).value;
		assert.deepEqual(
			[...apps.byId.values()].map(({ value }) => [value.id, value.listed]),
			[
				["test.admin", false],
				["test.home", true],
			],
		);
		assert.equal(apps.first?.id, "test.home");
	});
});

describe("a kind's views: the page's registration is the one list", () => {
	it("thingPage registers the views it is given, in that order (the first the default); the kind declares none", async () => {
		const view = (id: string, area: "main" | "page") => ({
			id: ids.view(id),
			title: title(id),
			area,
			component: View,
		});
		const facet = defineFacet((_host, self) => {
			thingPage(self, Board, {
				title: title("board"),
				icon: View,
				views: [view("test.board.full", "page"), view("test.board", "main"), view("test.board.extra", "main")],
			});
			thingPage(self, Defaults, { title: title("defaults"), icon: View, views: [] });
		});
		const page = await pageHost([{ name: "test-views", facet }]);
		const pages = (await page.registry(ThingPages, context)).value;
		assert.deepEqual(
			pages.get(Board.name)?.value.views.map(({ id, area }) => [id, area]),
			[
				["test.board.full", "page"],
				["test.board", "main"],
				["test.board.extra", "main"],
			],
		);
		assert.deepEqual(pages.get(Defaults.name)?.value.views, []);
		assert.equal("views" in Board.info, false);
	});

	it("a view's and a Settings part's `read`, a workspace view's, and `useThing`'s and `useWorkspace`'s, take only the kind's state members, typed in `data`", () => {
		// Type tests: never run, only checked.
		const _typed = (self: FacetSelf) => {
			const parts = { title: title("board"), icon: View };
			const board = { id: ids.view("test.board"), title: title("board"), area: "main" as const };
			const Reads = ({ held }: ThingViewProps<typeof Board, readonly ["notes"]>) => {
				void held.data.notes.text;
				return null;
			};
			const SettingsReads = ({ held }: ThingSettingsProps<typeof Board, readonly ["title"]>) => {
				void held.data.title;
				return null;
			};
			thingPage(self, Board, { ...parts, views: [{ ...board, component: Reads, read: ["notes"] }] });
			thingPage(self, Board, { ...parts, views: [{ ...board, component: View, read: ["title", "notes"] }] });
			thingPage(self, Board, { ...parts, views: [], settings: { component: SettingsReads, read: ["title"] } });
			// @ts-expect-error a view reading `notes` registered without it: its `data` would lack it
			thingPage(self, Board, { ...parts, views: [{ ...board, component: Reads }] });
			// @ts-expect-error no such member
			thingPage(self, Board, { ...parts, views: [{ ...board, component: View, read: ["note"] }] });
			// @ts-expect-error a Settings part reading `title` registered without it
			thingPage(self, Board, { ...parts, views: [], settings: { component: SettingsReads } });
			const held = useThing(Board, ids.workspace("w"), ids.thing("t", Board), ["notes"]);
			if (held.kind === "ready") void held.held.data.notes.text;
			// @ts-expect-error a method is no state member
			useThing(Board, ids.workspace("w"), ids.thing("t", Board), ["doRead"]);
			const workspace = useWorkspace(ids.workspace("w"), ["info", "children"]);
			if (workspace.kind === "ready") void workspace.held.data.children.rows;
			// @ts-expect-error no such member
			useWorkspace(ids.workspace("w"), ["kids"]);
			// A read promises only what it surely reads (Astra): what each alternative of a conditional read reads, a
			// widened read's members and a slot of several names as optional.
			const at = [ids.workspace("w"), ids.thing("t", Board)] as const;
			const flag = Math.random() > 0.5;
			const either = useThing(Board, ...at, flag ? (["notes"] as const) : (["notes", "title"] as const));
			if (either.kind === "ready") {
				void either.held.data.notes.text;
				// @ts-expect-error read by one alternative only
				void either.held.data.title.length;
			}
			const widened: readonly ("notes" | "title")[] = flag ? ["notes"] : [];
			const widely = useThing(Board, ...at, widened);
			if (widely.kind === "ready") {
				void widely.held.data.notes?.text;
				// @ts-expect-error a widened read's member may be absent
				void widely.held.data.notes.text;
			}
			const slot = useThing(Board, ...at, [flag ? "notes" : "title"] as const);
			if (slot.kind === "ready") {
				// @ts-expect-error a slot of several names reads either
				void slot.held.data.notes.text;
			}
			// A workspace view reads what its `read` names, never what its component would have (Astra, milestone 2).
			const wide = { id: ids.view("test.wide"), title: title("wide") };
			const Children = ({ held }: WorkspaceViewProps<readonly ["children"]>) => {
				void held.data.children.rows;
				return null;
			};
			workspaceView(self, { ...wide, component: Children, read: ["children"] });
			workspacePage(self, TestArea, { ...parts, views: [{ ...wide, component: Children, read: ["children"] }] });
			// @ts-expect-error a workspace view reading `children` registered without it
			workspaceView(self, { ...wide, component: Children });
			// @ts-expect-error not what the component reads
			workspaceView(self, { ...wide, component: Children, read: ["info"] });
			// @ts-expect-error `read` required where the read set names members, also given outright
			workspaceView<readonly ["children"]>(self, { ...wide, component: Children });
			// An app or a view without a route can't claim a route value (Astra).
			const TAB: RouteShape<string> = {
				parse: (segments) =>
					segments[0] === undefined ? undefined : { value: segments[0], inner: segments.slice(1) },
				format: (value) => [value],
			};
			const Tabbed = (_: AppProps<string>) => null;
			const Plain = (_: AppProps) => null;
			const app = { id: ids.view("test.app"), title: title("app"), icon: View };
			appView(self, { ...app, component: Tabbed, route: TAB, settingsPiece: "settings" });
			appView(self, { ...app, component: Plain });
			// @ts-expect-error a component taking a piece's value, and no route
			appView(self, { ...app, component: Tabbed });
			// @ts-expect-error a Settings piece needs a route
			appView(self, { ...app, component: Plain, settingsPiece: "settings" });
			// @ts-expect-error a component that may send `undefined` needs a shape that formats it (Astra, milestone 3)
			appView(self, { ...app, component: (_: AppProps<string | undefined>) => null, route: TAB });
			// A route whose shape may be none sends no value one of its two routes can't take.
			const maybe = useHostedRoute(flag ? TAB : undefined, [], () => {});
			// @ts-expect-error `undefined` reaches the shape's formatter where there is one
			maybe.go(undefined);
			// A route of one of two shapes, or of a registration's erased shape, sends nothing (Astra, milestone 4).
			const COUNT: RouteShape<number> = {
				parse: (segments) => (segments[0] === undefined ? undefined : { value: Number(segments[0]), inner: [] }),
				format: (value) => [String(value)],
			};
			const ofTwo = useHostedRoute(flag ? TAB : COUNT, [], () => {});
			// @ts-expect-error neither shape formats `undefined`
			ofTwo.go(undefined);
			const registered = useHostedRoute(useRegistry(Apps)?.first?.route, [], () => {});
			// @ts-expect-error the registered app's formatter may take no `undefined`
			registered.replace(undefined);
			const TabbedPerson = (_: PersonViewProps<string>) => null;
			personView(self, { id: ids.view("test.person"), title: title("person"), component: TabbedPerson, route: TAB });
			// @ts-expect-error a view component taking a piece's value, and no route
			personView(self, { id: ids.view("test.person"), title: title("person"), component: TabbedPerson });
			// @ts-expect-error a workspace kind's own view reading `children` registered without it
			workspacePage(self, TestArea, { ...parts, views: [{ ...wide, component: Children }] });
			// @ts-expect-error not what the component reads
			workspacePage(self, TestArea, { ...parts, views: [{ ...wide, component: Children, read: ["info"] }] });
		};
	});
});

describe("a workspace kind's views: the page's registration is the one list", () => {
	const Place = testNames.workspace("plain", {
		leaf: false,
		make: { atLeast: "editor", for: "people" },
		input: obj({}),
	});
	const Other = testNames.workspace("other", {
		leaf: false,
		make: { atLeast: "editor", for: "people" },
		input: obj({}),
	});
	const own = { id: ids.view("test.own"), title: title("own"), component: View } as const;
	const admin = { id: ids.view("test.named") } as const;

	it("workspacePage registers its own views and the all-workspace views it names, in the order given; none when left out", async () => {
		const facet = defineFacet((_host, self) => {
			workspacePage(self, Place, { title: title("plain"), icon: View, views: [admin, own] });
			workspacePage(self, Other, { title: title("other"), icon: View });
		});
		const page = await pageHost([{ name: "test-views", facet }]);
		const pages = (await page.registry(WorkspacePages, context)).value;
		assert.deepEqual(
			pages.get(Place.name)?.value.views.map((view) => (view.kind === "own" ? view.entry.id : `named ${view.id}`)),
			["named test.named", "test.own"],
		);
		assert.deepEqual(pages.get(Other.name)?.value.views, []);
		assert.equal("views" in Place.info, false);
	});
});

describe("the things plugin's web facet", () => {
	it("composes other languages' plugin texts by canonical locale and name, its own texts, and its workspace kinds' page entries", async () => {
		const texts = (entries: readonly PluginTextsEntry[]) =>
			defineFacet((_host, self) => self.contribute(PluginTexts, entries));
		const page = await pageHost([
			{ name: "a-de", facet: texts([{ locale: "de", plugins: { "pi.notes": { title: "Notizen" } } }]) },
			{
				name: "b-de",
				facet: texts([
					{
						locale: "DE",
						plugins: { "pi.notes": { title: "Notizbuch" }, "pi.files": { description: "Dateien." } },
					},
					{ locale: "not a locale!", plugins: { "pi.notes": { title: "x" } } },
				]),
			},
		]);
		const index = (await page.registry(PluginTexts, context)).value;
		assert.deepEqual([...index.keys()], ["de"]);
		assert.deepEqual(
			Object.fromEntries(index.get("de")!),
			{ "pi.notes": { title: "Notizen" }, "pi.files": { description: "Dateien." } },
			"the first plugin's title kept",
		);
		const reported = JSON.stringify(errors);
		assert.ok(reported.includes("pi.notes in de is contributed twice"), reported);
		assert.ok(reported.includes('\\"not a locale!\\" is no locale'), reported);
		const workspaceKinds = (await page.registry(WorkspacePages, context)).value;
		assert.deepEqual([...workspaceKinds.keys()].sort(), ["pi.things.pi"]);
		const catalogs = (await page.registry(Translations, context)).value.catalogs;
		assert.ok(catalogs.get("pi.things")?.get("en") !== undefined);
	});

	it("draws every icon of the manifests' set as its own, anything else as the shapes icon", () => {
		for (const name of PLUGIN_ICONS) if (name !== "shapes") assert.notEqual(pluginIcon(name), pluginIcon(null), name);
		assert.equal(pluginIcon("rocket_launch"), pluginIcon("shapes"));
		// An inherited property of the set is no icon of it.
		assert.equal(pluginIcon("constructor"), pluginIcon("shapes"));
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
	it("takes its group's heading from its owner only", async () => {
		const page = await pageHost([
			{
				name: "test-devices",
				facet: defineFacet((_host, self) => {
					interfaceHeading(self, Device, { title: title("devices"), icon: View });
				}),
			},
			{
				name: "test-other",
				facet: defineFacet((_host, self) => {
					interfaceHeading(self, Device, { title: title("not-mine"), icon: View });
				}),
			},
		]);
		const headings = (await page.registry(InterfaceHeadings, context)).value;
		// The owner is the plugin the server names for the interface (`ThingKindsView`'s interfaces).
		assert.equal(headingOf(headings, Device.name, "test-devices")?.title.key, "devices");
		assert.equal(headingOf(headings, Device.name, undefined), undefined);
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

	it("shows Not available, naming nothing, when the thing is denied, and draws no view", async () => {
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
		await w.shows("[data-host] [data-things-not-available]");
		assert.equal(await w.gone("[data-bell]"), true);
	});

	it("keeps the view up, its hold one answer, while the thing loads again after it was live (the link dropped)", async () => {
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
		// The hold stayed ready with its one answer while the reference loaded again: no holder rendered for the drop.
		assert.deepEqual(await w.value("hooksProbe.states"), ["ready"]);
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

	it("useThing: loading, then ready with its reference, its ticks followed live, unavailable once taken out", async () => {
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
		await w.shows(`[data-thing="unavailable"]`);
	});

	it("useThing: unavailable for a thing where the person is not", async () => {
		const bell = await w.bell({ workspace: ids.workspace(w.secret) });
		await w.probe("thing", { w: w.secret, t: bell });
		await w.shows(`[data-thing="unavailable"]`);
	});

	it("useWorkspace: loading, then ready with its info followed live, unavailable once taken out", async () => {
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
		await w.shows(`[data-workspace="unavailable"]`);
	});

	it("useWorkspace: unavailable for a workspace the person is not in", async () => {
		await w.probe("workspace", { w: w.secret });
		await w.shows(`[data-workspace="unavailable"]`);
	});
});
