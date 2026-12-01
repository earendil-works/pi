// A kind's page side (`thing-page.ts`, target §5, §19) on a host with the things plugin's web facet: a facet's several
// `thingPage` calls go into one contribution to `things.pages` (one entry per kind, its views and Settings holding the
// thing themselves, its make step kept); a second plugin's page entry for a taken kind is reported and the first by
// plugin name keeps it; `pluginTitle` gives each plugin its one heading; the things plugin's own heading, texts and its
// workspace kinds' page entries (`workspacePage`, `things.workspace-pages`) are there; a kind implementing an interface
// takes a page entry as any kind, its views getting its merged contract's reference; a kind registers without its look
// too; a kind's and a workspace kind's page register exactly the views it declares; an interface's group heading is its
// owner's only (`headingOf`), and every plugin's interface-wide views are offered.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	defineWorkspace,
	type FacetSelf,
	type Host,
	type HostError,
	obj,
	type P4Principal,
	type PluginFacet,
	Translations,
	translationsFacet,
} from "@earendil-works/p4/v1";
import { servePageRegistries } from "../page-registries.ts";
import {
	headingOf,
	InterfaceHeadings,
	InterfaceViews,
	interfaceHeading,
	interfaceViews,
	PluginTitles,
	pluginTitle,
	ThingPages,
	type ThingViewProps,
	thingPage,
	WorkspacePages,
	workspacePage,
} from "../thing-page.ts";
import { Device, Remote } from "./devices.ts";
import { Board, Defaults } from "./kinds.ts";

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
	const loaded = await host.load([kit, { name: "@earendil-works/p4-things", facet: thingsWeb }, ...more], context);
	assert.deepEqual(loaded.failed, []);
	return host;
}

describe("a kind's page entry", () => {
	it("collects a facet's kinds into one contribution; views and Settings hold the thing, the make step is kept", async () => {
		const Make = () => null;
		const facet = defineFacet((_host, self) => {
			pluginTitle(self, { title: title("plugin"), Icon: View });
			thingPage(self, Board, {
				title: title("board"),
				Icon: View,
				views: [
					{ view: "test.board", title: title("view"), area: "main", View },
					{ view: "test.board.full", title: title("full"), area: "page", View },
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
		const RemoteView = ({ ref }: ThingViewProps<typeof Remote>) => {
			// The interface's status and the kind's own address: both typed.
			const status: "ready" | "unavailable" | undefined = ref.status?.value;
			const address: string | undefined = ref.address?.value;
			void [status, address];
			return null;
		};
		const facet = defineFacet((_host, self) =>
			thingPage(self, Remote, {
				title: title("devices"),
				Icon: View,
				views: [{ view: "test.remote", title: title("device"), area: "main", View: RemoteView }],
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
						{ view: "test.board", title: title("view"), area: "main", View },
						{ view: "test.board.full", title: title("full"), area: "page", View },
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

describe("a kind's declared views (typed parts)", () => {
	it("thingPage registers exactly the declared ids in their order: the types refuse others, and so does the load", async () => {
		const view = <const Id extends string>(id: Id) => ({ view: id, title: title(id), area: "main" as const, View });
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
});

describe("a workspace kind's declared views", () => {
	const Declaring = defineWorkspace("test.declaring", {
		leaf: false,
		makers: "people",
		input: obj({}),
		views: ["test.own", "things.admin"],
	});
	const Plain = defineWorkspace("test.plain", { leaf: false, makers: "people", input: obj({}) });
	const own = { view: "test.own", title: title("own"), View } as const;
	const admin = { view: "things.admin" } as const;

	it("workspacePage registers exactly the declared ids in their order, a named view counting: the load refuses others", async () => {
		for (const [Kind, views] of [
			[Declaring, undefined],
			[Declaring, [own]],
			[Declaring, [admin, own]],
			[Plain, [own]],
		] as const) {
			// The types refuse each of these too (below); a JavaScript caller or a cast reaches the load's check.
			const facet = defineFacet((_host, self) => {
				workspacePage(self, Kind, { title: title("kind"), Icon: View, views } as never);
			});
			const tried = createHost<P4Principal>({ readyTimeout: 2000, onError: () => {} });
			try {
				const loaded = await tried.load([{ name: "test-views", facet }], context);
				const declared = Kind === Declaring ? "test\\.own, things\\.admin" : "";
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
			workspacePage(self, Plain, { title: title("plain"), Icon: View });
		});
		const page = await pageHost([{ name: "test-views", facet }]);
		const entry = (await page.registry(WorkspacePages, context)).value.get(Declaring.name)?.value;
		assert.deepEqual(
			entry?.views.map((view) => (view.kind === "own" ? view.entry.view : `named ${view.view}`)),
			["test.own", "named things.admin"],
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
			workspacePage(self, Plain, { title: title("plain"), Icon: View, views: [own] });
			workspacePage(self, Plain, { title: title("plain"), Icon: View, views: [] });
		};
	});
});

describe("the things plugin's web facet", () => {
	it("gives each plugin its heading, its own texts, and its workspace kinds' page entries", async () => {
		const facet = defineFacet((_host, self) => pluginTitle(self, { title: title("plugin"), Icon: View }));
		const page = await pageHost([{ name: "test-board", facet }]);
		const titles = (await page.registry(PluginTitles, context)).value;
		assert.deepEqual([...titles].map(([plugin, { value }]) => [plugin, value.title.key]).sort(), [
			["@earendil-works/p4-things", "workspaces"],
			["test-board", "plugin"],
		]);
		const workspaceKinds = (await page.registry(WorkspacePages, context)).value;
		assert.deepEqual([...workspaceKinds.keys()].sort(), ["things.pi", "things.plain"]);
		const catalogs = (await page.registry(Translations, context)).value.catalogs;
		assert.ok(catalogs.get("things")?.get("en") !== undefined);
	});
});

describe("an interface on the page", () => {
	it("takes its group's heading from its owner only, and offers every plugin's interface-wide views", async () => {
		const views = (view: string) => [{ view, title: title(view), area: "main" as const, View: () => null }];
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
