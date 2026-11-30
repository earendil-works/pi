// A kind's page side (`thing-page.ts`, target §5, §19) on a host with the things plugin's web facet: a facet's several
// `thingPage` calls go into one contribution to `things.pages` (one entry per kind, its views and Settings holding the
// thing themselves, its make step kept); a second plugin's page entry for a taken kind is reported and the first by
// plugin name keeps it; `pluginTitle` gives each plugin its one heading; the things plugin's own heading, texts and
// workspace family members' page parts are there; a family's kind takes a page entry too, its views getting the family's
// reference and its make step the family's input.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	type Host,
	type HostError,
	type P4Principal,
	type PluginFacet,
	Translations,
	translationsFacet,
} from "@earendil-works/p4/v1";
import { FamilyMemberRegistries } from "../family.ts";
import { PluginTitles, pluginTitle, ThingPages, type ThingViewProps, thingPage } from "../thing-page.ts";
import thingsWeb from "../web.ts";
import { WorkspaceKind } from "../workspace.ts";
import { Device } from "./devices.ts";
import { Board, Defaults } from "./kinds.ts";

const title = (key: string) => ({ namespace: "test", key, params: [] });

/** A component standing in for a view (never rendered here). */
const View = () => null;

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

	it("takes a family's kind: its views get the family's reference, typed", async () => {
		const DeviceView = ({ ref }: ThingViewProps<typeof Device>) => {
			// The family's contract: its status member is typed.
			const status: "ready" | "unavailable" | undefined = ref.status?.value;
			void status;
			return null;
		};
		const facet = defineFacet((_host, self) =>
			thingPage(self, Device, {
				title: title("devices"),
				Icon: View,
				views: [{ view: "test.device", title: title("device"), area: "main", View: DeviceView }],
			}),
		);
		const pages = (await (await pageHost([{ name: "test-devices", facet }])).registry(ThingPages, context)).value;
		assert.deepEqual(
			pages.get(Device.name)?.value.views.map(({ view }) => view),
			["test.device"],
		);
		assert.deepEqual(errors, []);
	});

	it("keeps a taken kind's entry of the first plugin by name and reports the second", async () => {
		const page = (key: string) =>
			defineFacet((_host, self) => thingPage(self, Board, { title: title(key), Icon: View, views: [] }));
		const pages = (
			await (
				await pageHost([
					{ name: "test-b", facet: page("b") },
					{ name: "test-a", facet: page("a") },
				])
			).registry(ThingPages, context)
		).value;
		assert.deepEqual([pages.get(Board.name)?.plugin, pages.get(Board.name)?.value.title.key], ["test-a", "a"]);
		assert.ok(JSON.stringify(errors).includes("contributed twice"), JSON.stringify(errors));
	});
});

describe("the things plugin's web facet", () => {
	it("gives each plugin its heading, its own texts, and its workspace family members' look", async () => {
		const facet = defineFacet((_host, self) => pluginTitle(self, { title: title("plugin"), Icon: View }));
		const page = await pageHost([{ name: "test-board", facet }]);
		const titles = (await page.registry(PluginTitles, context)).value;
		assert.deepEqual([...titles].map(([plugin, { value }]) => [plugin, value.title.key]).sort(), [
			["@earendil-works/p4-things", "workspaces"],
			["test-board", "plugin"],
		]);
		const members = (await page.registry(FamilyMemberRegistries.page, context)).value.get(WorkspaceKind.name);
		assert.deepEqual([...(members?.keys() ?? [])].sort(), ["things.pi", "things.plain"]);
		const catalogs = (await page.registry(Translations, context)).value.catalogs;
		assert.ok(catalogs.get("things")?.get("en") !== undefined);
	});
});
