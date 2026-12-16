// The owner's Plugins page on page stand-ins (`plugins-page.tsx`), the owner's `pi.control.plugins` served by the test:
// a plugin's sheet is its row's own, so a discovery without that plugin closes the sheet and leaves its history entry
// (Back then goes where it should, and the plugin found again opens nothing by itself); a plugin is named by the title
// it gives (`pluginTitle`), found by its folder, only while it is chosen, else by its manifest's title; a refused folder
// says it still runs and why it is refused, a shadowed one what shadows it; two folders of one Chord name in two roots
// are two rows; Apply counts every change in the marks, whatever rows are loaded and whatever their verdicts.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	allow,
	constant,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	type PluginPath,
	thingsMessages,
} from "@earendil-works/p4/v1";
import {
	ControlPlugins,
	FailingOrder,
	type PluginDetails,
	type PluginEntry,
	PluginEntryOrder,
	type PluginEntryState,
	ProblemOrder,
} from "@earendil-works/p4/v1/control";
import { ids } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns, type StandIn, standInRows } from "@earendil-works/p4/v1/testing/page";
import { FolderIcon, pluginTitle } from "@earendil-works/p4/v1/web";
import { waitFor } from "@testing-library/dom";
import { PluginsPage } from "../plugins-page.tsx";

const pi = ids.workspace("pi");

/** Plugin folder `plugin` of `root` (the built-ins' by default), running unless `state` says else, without a manifest. */
const row = (
	plugin: string,
	state: PluginEntryState = { kind: "loaded" },
	root = "/p4/plugins",
	title?: string,
): PluginEntry => ({
	plugin: plugin as PluginPath,
	root,
	origin: "earendil",
	rootRequired: root === "/p4/plugins",
	manifest:
		title === undefined
			? null
			: {
					name: ids.plugin(plugin === "team/notes" ? "pi.notes" : `acme.${plugin}`),
					version: "1.0.0",
					title,
					description: "x",
					icon: null,
				},
	warnings: 0,
	needs: 0,
	state,
	switch: state.kind === "loaded" ? { kind: "free", on: true, from: "default" } : null,
});

/** A plugin's details where no case asks for them. */
const NO_DETAILS: PluginDetails = {
	warnings: [],
	requires: [],
	needs: [],
	neededBy: [],
	docs: { readme: false, changelog: false },
	folder: "",
};

describe("the owner's Plugins page", () => {
	let page: PageStandIns;
	const plugins = standInRows("plugins", PluginEntryOrder, []);
	const problems = standInRows("problems", ProblemOrder, []);
	const failing = standInRows("failing", FailingOrder, []);

	beforeEach(async () => {
		plugins.set([row("notes"), row("polls"), row("team/notes")]);
		const served: StandIn = {
			serve: (host) =>
				host.serve(
					ControlPlugins,
					(_params, _principal, _admitted, self) => ({
						status: constant({ kind: "changed", count: 1 }),
						plugins: plugins.list(self, "plugins", { first: 200 }).value,
						problems: problems.list(self, "problems").value,
						failing: failing.list(self, "failing").value,
						marks: constant({ dirty: [ids.pluginPath("p200")], install: [], set: true, base: [] }),
						lastApply: constant(null),
						supervised: constant(false),
						apply: async () => ({ seq: 1 }),
						restart: async () => ({}),
						more: async () => null,
						details: async () => NO_DETAILS,
						file: async () => ({ kind: "none" }) as const,
						topics: async () => ({ topics: [], more: false }),
					}),
					{ admit: () => constant(allow({})) },
				),
		};
		page = await pageStandIns(
			{
				as: { person: ids.person("anna"), name: "Anna", owner: true },
				tree: { workspace: pi, kind: ids.kind("pi.things.pi"), name: "Root" },
				builtIns: ["things"],
				// A plugin in folder `team/notes` named otherwise: its title is found by its folder.
				facets: [
					{
						name: "team/notes",
						facet: defineFacet((_host, self) =>
							pluginTitle(self, {
								plugin: ids.plugin("acme.notes"),
								title: thingsMessages.message("workspaces"),
								icon: FolderIcon,
							}),
						),
					},
				],
				serve: [plugins, problems, failing, served],
			},
			context,
		);
	});

	afterEach(async () => {
		await page.close(context);
	});

	// Page audit round 2 (chrome-files): the page guessed a plugin's declared name from its folder.
	it("names a plugin by the title it gives, found by its folder whatever its declared name", async () => {
		page.render(<PluginsPage />);
		await waitFor(() =>
			assert.ok(
				document.querySelector('[data-chrome-plugin="team/notes"]')?.textContent?.includes("Workspaces"),
				"team/notes titled by its pluginTitle",
			),
		);
		assert.deepEqual(page.errors, []);
	});

	it("names a folder without a page title by its manifest, says a refused one still runs and why, and what shadows one", async () => {
		plugins.set([
			row("polls", { kind: "refused_running", reason: 'plugin.json: "pi.polls" is reserved' }, "/own", "Polls"),
			row(
				"tally",
				{ kind: "shadowed", by: { kind: "row", plugin: ids.pluginPath("tally"), root: "/own" } },
				"/shared",
				"Tally",
			),
			row("tally", { kind: "loaded" }, "/own", "Tally"),
		]);
		page.render(<PluginsPage />);
		const refused = await waitFor(() => {
			const found = document.querySelector<HTMLElement>('[data-chrome-plugin="polls"]');
			assert.ok(found !== null);
			assert.ok(found.textContent?.includes("Polls"), "titled by its manifest");
			return found;
		});
		assert.equal(refused.dataset.chromePluginState, "refused_running");
		assert.ok(refused.textContent?.includes("refused · still running"));
		const tallies = document.querySelectorAll<HTMLElement>('[data-chrome-plugin="tally"]');
		assert.deepEqual(
			[...tallies].map((each) => each.dataset.chromePluginState),
			["loaded", "shadowed"],
			"one row per folder, the shadowed copy last",
		);
		await page.user.click(refused);
		await waitFor(() => assert.ok(sheetOf("polls")?.textContent?.includes('"pi.polls" is reserved')));
		page.back();
		await waitFor(() => assert.ok(sheetOf("polls") === null));
		await page.user.click(tallies[1]!);
		await waitFor(() =>
			assert.ok(document.querySelector("[data-chrome-plugin-shadowed]")?.textContent?.includes("/own/tally")),
		);
		assert.deepEqual(page.errors, []);
	});

	const sheetOf = (plugin: string) => document.querySelector(`[data-chrome-plugin-sheet="${plugin}"]`);

	// Page audit: losing the row hid the sheet's dialog but kept its history entry: Back then closed an invisible sheet,
	// and the plugin found again before Back showed its sheet anew.
	it("closes a plugin's sheet and leaves its history entry once the plugin is gone", async () => {
		page.render(<PluginsPage />);
		const polls = await waitFor(() => {
			const found = document.querySelector<HTMLElement>('[data-chrome-plugin="polls"]');
			assert.ok(found !== null);
			return found;
		});
		const at = page.history.index;
		await page.user.click(polls);
		await waitFor(() => assert.ok(sheetOf("polls") !== null));
		await waitFor(() => assert.equal(page.history.index, at + 1));
		plugins.set([row("notes")]);
		await waitFor(() => assert.ok(sheetOf("polls") === null));
		await waitFor(() => assert.equal(page.history.index, at));
		// Found again: nothing opens by itself.
		plugins.set([row("notes"), row("polls")]);
		await waitFor(() => assert.ok(document.querySelector('[data-chrome-plugin="polls"]') !== null));
		await new Promise((turn) => setTimeout(turn, 50));
		assert.ok(sheetOf("polls") === null);
		assert.equal(page.history.index, at);
		assert.deepEqual(page.errors, []);
	});

	it("offers Apply for every change, also one past the rows loaded so far", async () => {
		plugins.set(
			Array.from({ length: 201 }, (_, i) =>
				row(`p${String(i).padStart(3, "0")}`, i === 200 ? { kind: "changed" } : { kind: "loaded" }),
			),
		);
		page.render(<PluginsPage />);
		await waitFor(() => assert.ok(document.querySelector("[data-chrome-plugins-more]") !== null));
		assert.ok(
			document.querySelector("[data-chrome-plugins-apply]") !== null,
			document.querySelector("[data-chrome-plugins-status]")?.textContent ?? "no status",
		);
	});
	it("offers Apply for a changed folder whatever its verdict: a refused one that still runs", async () => {
		plugins.set([row("p200", { kind: "refused_running", reason: "no plugin.json" })]);
		page.render(<PluginsPage />);
		await waitFor(() => assert.ok(document.querySelector("[data-chrome-plugin]") !== null));
		assert.ok(
			document.querySelector("[data-chrome-plugins-apply]") !== null,
			document.querySelector("[data-chrome-plugins-status]")?.textContent ?? "no status",
		);
	});
	it("titles a refused folder by its own manifest, also while its old code runs, never by the running page's title", async () => {
		plugins.set([row("team/notes", { kind: "refused_running", reason: "name reserved" }, "/own", "My copy")]);
		page.render(<PluginsPage />);
		await waitFor(() => assert.ok(document.querySelector("[data-chrome-plugin]") !== null));
		assert.ok(
			document.querySelector("[data-chrome-plugin]")?.textContent?.includes("My copy"),
			document.querySelector("[data-chrome-plugin]")?.textContent ?? "no row",
		);
	});
});
