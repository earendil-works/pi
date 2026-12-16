// The owner's Plugins page on page stand-ins (`plugins-page.tsx`), the owner's `pi.control.plugins` served by the test:
// a plugin's sheet is its row's own, so a discovery without that plugin closes the sheet and leaves its history entry
// (Back then goes where it should, and the plugin found again opens nothing by itself); a plugin is named by its
// manifest's title, in German through `PluginTexts` (a refused copy saying another plugin's name keeps its own English),
// a folder without a manifest by its name in words; a refused folder says it still runs and why it is refused, a
// shadowed one what shadows it; two folders of one Chord name in two roots are two rows; Apply counts every change in
// the marks, whatever rows are loaded and whatever their verdicts. The device policy over plugins: the owner's folders
// left out say so and why; a change of it needs a restart (listed apart from base files, Restart offered where a
// supervisor runs the server); a problem in it says the next start would refuse, and no Restart is offered.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	allow,
	constant,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	type PluginMarks,
	type PluginPath,
	type PluginsPolicy,
} from "@earendil-works/p4/v1";
import {
	ControlPlugins,
	FailingOrder,
	type PluginDetails,
	type PluginEntry,
	PluginEntryOrder,
	type PluginEntryState,
	type PluginsStatus,
	ProblemOrder,
} from "@earendil-works/p4/v1/control";
import { ids } from "@earendil-works/p4/v1/testing";
import {
	type PageStandIns,
	pageStandIns,
	type StandIn,
	standInRows,
	standInValue,
} from "@earendil-works/p4/v1/testing/page";
import { PluginTexts } from "@earendil-works/p4/v1/web";
import { waitFor } from "@testing-library/dom";
import { QUIET_SOURCES } from "../../../test/owner-plugins-stand-in.ts";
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
					name: ids.plugin(`acme.${plugin.replace("/", "-")}`),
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

/** No device policy over plugins: the owner's folders load, nothing waits for a restart. */
const NO_POLICY: PluginsPolicy = { ownFolder: { on: true, origin: null }, change: { kind: "same" } };

/** The marks with one plugin changed and no base file. */
const MARKS: PluginMarks = { dirty: [ids.pluginPath("p200")], install: [], set: true, base: [] };

describe("the owner's Plugins page", () => {
	let page: PageStandIns;
	const plugins = standInRows("plugins", PluginEntryOrder, []);
	const problems = standInRows("problems", ProblemOrder, []);
	const failing = standInRows("failing", FailingOrder, []);
	const status = standInValue<PluginsStatus>({ kind: "changed", count: 1 });
	const marks = standInValue<PluginMarks>(MARKS);
	const policy = standInValue<PluginsPolicy>(NO_POLICY);
	const supervised = standInValue<boolean>(false);

	beforeEach(async () => {
		status.set({ kind: "changed", count: 1 });
		plugins.set([row("notes"), row("polls"), row("team/notes", { kind: "loaded" }, "/p4/plugins", "Notes")]);
		marks.set(MARKS);
		policy.set(NO_POLICY);
		supervised.set(false);
		const served: StandIn = {
			serve: (host) =>
				host.serve(
					ControlPlugins,
					(_params, _principal, _admitted, self) => ({
						status: status.watch(self),
						plugins: plugins.list(self, "plugins", { first: 200 }).value,
						problems: problems.list(self, "problems").value,
						failing: failing.list(self, "failing").value,
						marks: marks.watch(self),
						lastApply: constant(null),
						supervised: supervised.watch(self),
						policy: policy.watch(self),
						apply: async () => ({ seq: 1 }),
						restart: async () => ({}),
						switch: async () => ({ kind: "delivered", switched: [], sources: [], record: null }),
						more: async () => null,
						details: async () => NO_DETAILS,
						file: async () => ({ kind: "none" }) as const,
						topics: async () => ({ topics: [], more: false }),
						...QUIET_SOURCES,
					}),
					{ admit: () => constant(allow({})) },
				),
		};
		page = await pageStandIns(
			{
				as: { person: ids.person("anna"), name: "Anna", owner: true },
				tree: { workspace: pi, kind: ids.kind("pi.things.pi"), name: "Root" },
				// German texts of the page's own words and of the built-ins, for a reader asking for German.
				builtIns: ["things", "translations-de"],
				// The German titles of `acme.team-notes` and `acme.polls`.
				facets: [
					{
						name: "acme-de",
						facet: defineFacet((_host, self) =>
							self.contribute(PluginTexts, [
								{
									locale: "de",
									plugins: { "acme.team-notes": { title: "Notizen" }, "acme.polls": { title: "Umfragen" } },
								},
							]),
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

	it("names a plugin by its manifest's title, in the reader's language where a translation gives one", async () => {
		page.render(<PluginsPage />);
		const titled = (plugin: string, title: string) =>
			waitFor(() =>
				assert.ok(
					document.querySelector(`[data-chrome-plugin="${plugin}"]`)?.textContent?.includes(title),
					`${plugin} titled ${title}`,
				),
			);
		await titled("team/notes", "Notes");
		await titled("notes", "Notes");
		page.behavior.setLanguage("de");
		await titled("team/notes", "Notizen");
		// A refused copy saying a translated plugin's name reads its own English.
		plugins.set([row("polls", { kind: "refused", reason: "plugin.json: version: missing" }, "/own", "Polls copy")]);
		await titled("polls", "Polls copy");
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
	it("says the owner's folders aren't loaded, and the device policy's file that says so", async () => {
		policy.set({ ownFolder: { on: false, origin: "/etc/pi/pi.json" }, change: { kind: "same" } });
		page.render(<PluginsPage />);
		await waitFor(() =>
			assert.equal(
				document.querySelector("[data-chrome-plugins-own-folder]")?.textContent,
				"Your plugin folders (p4 paths: plugins) aren't loaded: set by device policy (/etc/pi/pi.json)",
			),
		);
		policy.set(NO_POLICY);
		await waitFor(() => assert.ok(document.querySelector("[data-chrome-plugins-own-folder]") === null));
		assert.deepEqual(page.errors, []);
	});

	it("needs a restart for base files, for the device policy, and for both, each listed apart", async () => {
		supervised.set(true);
		page.render(<PluginsPage />);
		const restartSheet = async () => {
			await page.user.click(document.querySelector<HTMLElement>("[data-chrome-plugins-restart-row]")!);
			return waitFor(() => {
				const sheet = document.querySelector("[data-chrome-plugins-restart-sheet]");
				assert.ok(sheet !== null);
				return sheet;
			});
		};
		const changed: PluginsPolicy = {
			...NO_POLICY,
			change: { kind: "changed", fields: ["deny"], origins: ["/etc/pi/pi.d/50-ports.json"] },
		};
		for (const [base, device] of [
			[["src/server.ts"], NO_POLICY],
			[[], changed],
			[["src/server.ts"], changed],
		] as const) {
			marks.set({ ...MARKS, base: [...base] });
			policy.set(device);
			await waitFor(() => assert.ok(document.querySelector("[data-chrome-plugins-restart-go]") !== null));
			const sheet = await restartSheet();
			assert.equal(sheet.textContent?.includes("src/server.ts"), base.length > 0, "the base files, when changed");
			assert.equal(
				sheet.textContent?.includes("Device policy changed: deny (/etc/pi/pi.d/50-ports.json)"),
				device === changed,
				"the device policy's change, when changed",
			);
			page.back();
			await waitFor(() => assert.ok(document.querySelector("[data-chrome-plugins-restart-sheet]") === null));
		}
		assert.deepEqual(page.errors, []);
	});

	it("says a problem in the device policy makes the next start refuse, and offers no Restart", async () => {
		supervised.set(true);
		status.set({ kind: "policy" });
		marks.set({ ...MARKS, base: ["src/server.ts"] });
		policy.set({
			...NO_POLICY,
			change: { kind: "invalid", problems: ["/etc/pi/pi.json /plugins/deny/0: pi.ssh is both required and denied"] },
		});
		page.render(<PluginsPage />);
		await waitFor(() =>
			assert.ok(
				document
					.querySelector("[data-chrome-plugins-policy-problem]")
					?.textContent?.includes("pi.ssh is both required and denied"),
			),
		);
		assert.equal(document.querySelector("[data-chrome-plugins-status]")?.textContent, "Device policy has a problem");
		assert.ok(document.querySelector("[data-chrome-plugins-restart-go]") === null, "no Restart");
		assert.deepEqual(page.errors, []);
	});

	// Astra, W1 review: the confirm stayed open, its Restart enabled, after the device policy turned invalid.
	it("withdraws Restart's confirm once the next start would refuse, and asks afresh once it is fixed", async () => {
		supervised.set(true);
		marks.set({ ...MARKS, base: ["src/server.ts"] });
		page.render(<PluginsPage />);
		const go = await waitFor(() => {
			const found = document.querySelector<HTMLElement>("[data-chrome-plugins-restart-go]");
			assert.ok(found !== null);
			return found;
		});
		const at = page.history.index;
		await page.user.click(go);
		const confirm = "[data-chrome-plugins-restart-confirm]";
		await waitFor(() => assert.ok(document.querySelector(confirm) !== null));
		await waitFor(() => assert.equal(page.history.index, at + 1));
		policy.set({ ...NO_POLICY, change: { kind: "invalid", problems: ["/etc/pi/pi.json /plugins/deny/0: bad"] } });
		await waitFor(() => assert.ok(document.querySelector(confirm) === null, "the confirm withdrawn"));
		await waitFor(() => assert.equal(page.history.index, at, "its history entry with it"));
		assert.ok(document.querySelector("[data-chrome-plugins-restart-go]") === null, "no Restart");
		policy.set(NO_POLICY);
		await waitFor(() => assert.ok(document.querySelector("[data-chrome-plugins-restart-go]") !== null));
		assert.ok(document.querySelector(confirm) === null, "fixed, nothing asks by itself");
		assert.deepEqual(page.errors, []);
	});

	// Astra, W1 review: the sheet stayed open, empty, once its last reason went.
	it("closes Restart needed's sheet with its history entry once no reason is left", async () => {
		policy.set({ ...NO_POLICY, change: { kind: "changed", fields: ["deny"], origins: ["/etc/pi/pi.json"] } });
		page.render(<PluginsPage />);
		const row = await waitFor(() => {
			const found = document.querySelector<HTMLElement>("[data-chrome-plugins-restart-row]");
			assert.ok(found !== null);
			return found;
		});
		const at = page.history.index;
		await page.user.click(row);
		await waitFor(() => assert.ok(document.querySelector("[data-chrome-plugins-restart-sheet]") !== null));
		policy.set(NO_POLICY);
		await waitFor(() => assert.ok(document.querySelector("[data-chrome-plugins-restart-sheet]") === null));
		await waitFor(() => assert.equal(page.history.index, at));
		assert.deepEqual(page.errors, []);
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
	it("says the server's status, and counts Apply over the marks: each plugin changed or needing install once", async () => {
		status.set({ kind: "failed", count: 3 });
		marks.set({
			dirty: [ids.pluginPath("a"), ids.pluginPath("b")],
			install: [ids.pluginPath("b")],
			set: true,
			base: [],
		});
		page.render(<PluginsPage />);
		await waitFor(() =>
			assert.equal(document.querySelector("[data-chrome-plugins-status]")?.textContent, "3 plugins failed"),
		);
		assert.equal(document.querySelector("[data-chrome-plugins-apply]")?.textContent, "Apply 2 changes");
		status.set({ kind: "none" });
		await waitFor(() =>
			assert.equal(document.querySelector("[data-chrome-plugins-status]")?.textContent, "All plugins running"),
		);
	});
});
