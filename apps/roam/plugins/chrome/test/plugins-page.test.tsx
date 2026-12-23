// The owner's Plugins app on page stand-ins (`plugins-page.tsx`, `plugin-view.tsx`, `plugins-route.ts`), drawn at its
// address as the page root draws it, the owner's `pi.control.plugins` served by the test. Its addresses: each row of
// the route table parsed and formatted; a row's link (a switch's ⋯) to its plugin's view, one push, Back to the list; a deep link to a
// topic lands on it, "‹" goes up a step; a folder whose row holds a name moves to the name's address in place; a row
// past the first rows loaded is found by loading more; a plugin gone while its view shows says so. The view's texts:
// README, Changelog and topics (paged) read when it shows, again when its row changes, an older answer dropped, a
// failure shown with Retry; why a text isn't shown, with its size where known; nothing read for the list. A plugin is
// named by its
// manifest's title, in German through `PluginTexts` (a refused copy saying another plugin's name keeps its own English),
// a folder without a manifest by its name in words; a refused folder says it still runs and why it is refused, a
// shadowed one what shadows it; two folders of one Chord name in two roots are two rows; Apply shows the server's count
// of what it would take (`toApply`), whatever rows are loaded and whatever their verdicts. The device policy over plugins: the owner's folders
// left out say so and why; a change of it needs a restart (listed apart from base files, Restart offered where a
// supervisor runs the server); a problem in it says the next start would refuse, and no Restart is offered. Switches:
// the rows grouped by where they come from (Earendil, Installed, Yours), a free switch turning at once while its call
// is out ("Turning off…"), a required row without a switch (a link to its view), a locked one disabled with what locks
// it, a switch's ⋯ opening its view; a switch others need asks once (checked: them too, unchecked: the plugin alone,
// `others: "leave"`), Back closing the question; a refusal's words in the row's line. A plugin's page errors: counted on
// its row's line (its state loaded), listed on its view, the newest first.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	type ApplyRecord,
	allow,
	constant,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	epochOf,
	type PageError,
	type PluginMarks,
	type PluginOrigin,
	type PluginPath,
	type PluginRowKey,
	type PluginSourceKey,
	type PluginSwitch,
	type PluginsPolicy,
	type PluginText,
	type RecheckAnswer,
	type SwitchRequest,
} from "@earendil-works/pi-roam/v1";
import {
	type ApplyChange,
	ControlPlugins,
	FailingOrder,
	PageErrorOrder,
	type PluginDetails,
	type PluginEntry,
	PluginEntryOrder,
	type PluginEntryState,
	type PluginFileRef,
	type PluginsStatus,
	ProblemOrder,
	type SwitchedAnswer,
	type TopicRow,
} from "@earendil-works/pi-roam/v1/control";
import { DESKTOP, ids, PHONE } from "@earendil-works/pi-roam/v1/testing";
import {
	type PageStandIns,
	pageStandIns,
	type StandIn,
	standInRows,
	standInValue,
} from "@earendil-works/pi-roam/v1/testing/page";
import { appView, navigate, PageView, PluginTexts, ShapesIcon, usePageView } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { QUIET_SOURCES } from "../../../test/owner-plugins-stand-in.ts";
import { PluginsApp } from "../contract.web.ts";
import { messages } from "../messages.ts";
import { PluginsAppView } from "../plugins-page.tsx";
import { type PluginsRoute, pluginsPath, pluginsRoute } from "../plugins-route.ts";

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

/** Row `plugin` holding manifest name `name`, running. */
const named = (
	plugin: string,
	name: string,
	state: PluginEntryState = { kind: "loaded" },
	root = "/own",
): PluginEntry => ({
	...row(plugin, state, root, `Title of ${plugin}`),
	manifest: {
		name: ids.plugin(name),
		version: "1.2.0",
		title: `Title of ${plugin}`,
		description: "Its words",
		icon: null,
	},
});

/** The page drawing the address, as the page root does. */
function Page() {
	return <PageView current page={usePageView()} />;
}

/** The list's address. */
const LIST = pluginsPath({ kind: "list" });

/** Error `id` pages hit in plugin `plugin` (`null`: the page's own), at `web.tsx:<id>:5`, three times in two pages. */
const pageError = (id: number, plugin: string | null): PageError => ({
	id,
	plugin: plugin === null ? null : ids.pluginPath(plugin),
	kind: "render",
	message: `TypeError: broken ${id}`,
	where: `web.tsx:${id}:5`,
	component: "Row",
	stack: [`at Row (${plugin}/web.tsx:${id}:5)`],
	count: 3,
	pages: 2,
	first: ids.epochMs(1_000),
	last: ids.epochMs(2_000),
	by: { kind: "person", person: ids.person("ann") },
	name: "Ann",
	owner: true,
});

/** A plugin from `origin` with a manifest (name `acme.<folder>`, title `title`) and switch `current`. */
const listed = (
	folder: string,
	title: string,
	current: PluginSwitch,
	origin: PluginOrigin = "earendil",
	state: PluginEntryState = { kind: current.kind !== "required" && !current.on ? "off" : "loaded" },
): PluginEntry => ({
	...row(folder, state, `/roots/${origin}`, title),
	origin,
	rootRequired: false,
	manifest: {
		name: ids.plugin(`acme.${folder}`),
		version: "1.0.0",
		title,
		description: `What ${title} does`,
		icon: null,
	},
	switch: current,
});

/** A switch on or off by its manifest's default. */
const free = (on: boolean): PluginSwitch => ({ kind: "free", on, from: "default" });

/** A switch's answer: delivered. */
const DELIVERED: SwitchedAnswer = { kind: "delivered", switched: [], sources: [], record: null, states: [] };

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
const MARKS: PluginMarks = { dirty: [ids.pluginPath("p200")], install: [], restart: [], set: true, base: [] };

describe("the owner's Plugins page", () => {
	let page: PageStandIns | undefined;
	const plugins = standInRows("plugins", PluginEntryOrder, []);
	const problems = standInRows("problems", ProblemOrder, []);
	const failing = standInRows("failing", FailingOrder, []);
	const pageErrors = standInRows("page-errors", PageErrorOrder, []);
	const status = standInValue<PluginsStatus>({ kind: "changed", count: 1 });
	const marks = standInValue<PluginMarks>(MARKS);
	const policy = standInValue<PluginsPolicy>(NO_POLICY);
	const supervised = standInValue<boolean>(false);
	const lastApply = standInValue<ApplyRecord | null>(null);
	// What an Apply would take, as the server counts it (`toApplyOf`): MARKS' one change.
	const toApply = standInValue<number>(1);
	// What the view's reads answer, per case; each read recorded as `<method> <Chord name> <what>`.
	let reads: string[] = [];
	let details: (key: PluginRowKey) => Promise<PluginDetails> = async () => NO_DETAILS;
	let file: (key: PluginRowKey, file: PluginFileRef) => Promise<PluginText> = async () => ({ kind: "none" });
	let rechecked: RecheckAnswer = { kind: "applied", seq: 1 };
	// What What changed reads: what an Apply would take.
	let changes: ApplyChange[] = [];
	// What `more` waits for before and after it loaded its window, each call (none: it answers at once).
	let beforeMore: () => Promise<void> = async () => {};
	let afterMore: () => Promise<void> = async () => {};
	let topics: (key: PluginRowKey, after: string | null) => Promise<{ topics: TopicRow[]; more: boolean }> =
		async () => ({
			topics: [],
			more: false,
		});
	// The switches asked, and how the stand-in answers the next one.
	let sent: SwitchRequest[] = [];
	let answer: (request: SwitchRequest) => Promise<SwitchedAnswer> = async () => DELIVERED;

	beforeEach(() => {
		pageErrors.set([]);
		status.set({ kind: "changed", count: 1 });
		plugins.set([row("notes"), row("polls"), row("team/notes", { kind: "loaded" }, "/p4/plugins", "Notes")]);
		marks.set(MARKS);
		policy.set(NO_POLICY);
		supervised.set(false);
		lastApply.set(null);
		toApply.set(1);
		reads = [];
		details = async () => NO_DETAILS;
		file = async () => ({ kind: "none" });
		topics = async () => ({ topics: [], more: false });
		sent = [];
		answer = async () => DELIVERED;
		rechecked = { kind: "applied", seq: 1 };
		changes = [];
		beforeMore = async () => {};
		afterMore = async () => {};
	});

	/** The page opened at `address` (the list by default), drawing it. */
	const open = async (address = LIST, viewport = DESKTOP, owner = true): Promise<PageStandIns> => {
		const served: StandIn = {
			serve: (host) =>
				host.serve(
					ControlPlugins,
					(_params, _principal, _admitted, self) => {
						const listed = plugins.list(self, "plugins", { first: 200 });
						return {
							status: status.watch(self),
							plugins: listed.value,
							problems: problems.list(self, "problems").value,
							failing: failing.list(self, "failing").value,
							pageErrors: pageErrors.list(self, "page-errors").value,
							marks: marks.watch(self),
							toApply: toApply.watch(self),
							lastApply: lastApply.watch(self),
							supervised: supervised.watch(self),
							policy: policy.watch(self),
							apply: async () => ({ seq: 1 }),
							restart: async () => ({}),
							changes: async () => {
								reads.push("changes");
								return changes;
							},
							switch: async (request) => {
								sent.push(request);
								return answer(request);
							},
							recheck: async (key) => {
								reads.push(`recheck ${key.plugin}`);
								return rechecked;
							},
							more: async (ctx) => {
								await beforeMore();
								const loaded = await listed.more(ctx);
								await afterMore();
								return loaded;
							},
							details: async (key) => {
								reads.push(`details ${key.plugin}`);
								return await details(key);
							},
							file: async ({ file: which, ...key }) => {
								reads.push(`file ${key.plugin} ${which.kind === "topic" ? which.topic : which.kind}`);
								return await file(key, which);
							},
							topics: async ({ after, ...key }) => {
								reads.push(`topics ${key.plugin} ${after ?? ""}`);
								return await topics(key, after);
							},
							...QUIET_SOURCES,
						};
					},
					{ admit: () => constant(allow({})) },
				),
		};
		page = await pageStandIns(
			{
				as: { person: ids.person("anna"), name: "Anna", owner },
				tree: { workspace: pi, kind: ids.kind("pi.things.pi"), name: "Root" },
				// German texts of the page's own words and of the built-ins, for a reader asking for German.
				builtIns: ["things", "translations"],
				facets: [
					// The app from its source, as the chrome registers it.
					{
						name: "plugins-app",
						facet: defineFacet((_host, self) =>
							appView(self, {
								id: PluginsApp,
								title: messages.message("plugins"),
								icon: ShapesIcon,
								component: PluginsAppView,
								route: pluginsRoute,
								listed: false,
							}),
						),
					},
					// The German titles of `acme.team-notes` and `acme.polls`.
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
				serve: [plugins, problems, failing, pageErrors, served],
				address,
				viewport,
			},
			context,
		);
		page.render(<Page />);
		return page;
	};

	afterEach(async () => {
		await page?.close(context);
		page = undefined;
	});

	it("names a plugin by its manifest's title, in the reader's language where a translation gives one", async () => {
		const page = await open();
		const titled = (plugin: string, title: string) =>
			waitFor(() =>
				assert.ok(
					// The row's hooks sit on its switch where it has one: its title is the row's.
					document
						.querySelector(`[data-chrome-plugin="${plugin}"]`)
						?.closest("li")
						?.textContent?.includes(title),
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
		const page = await open();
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
		await waitFor(() => assert.ok(viewText()?.includes('"pi.polls" is reserved')));
		assert.equal(
			page.history.url,
			pluginsPath({ kind: "view", id: { kind: "folder", path: ids.pluginPath("polls") } }),
		);
		page.back();
		await waitFor(() => assert.equal(page.history.url, LIST));
		await waitFor(() => assert.ok(document.querySelectorAll('[data-chrome-plugin="tally"]').length === 2));
		await page.user.click(document.querySelectorAll<HTMLElement>('[data-chrome-plugin="tally"]')[1]!);
		await waitFor(() =>
			assert.ok(document.querySelector("[data-chrome-plugin-shadowed]")?.textContent?.includes("/own/tally")),
		);
		assert.equal(
			page.history.url,
			pluginsPath({ kind: "view", id: { kind: "shadowed", path: ids.pluginPath("tally") } }),
		);
		// Its winner's view, by the winner's Chord name: the folder address moves to the name it holds.
		await page.user.click(document.querySelector<HTMLElement>("[data-chrome-plugin-shadowed] a")!);
		await waitFor(() =>
			assert.equal(
				page.history.url,
				pluginsPath({ kind: "view", id: { kind: "plugin", name: ids.plugin("acme.tally") } }),
			),
		);
		assert.equal(
			document.querySelector("[data-chrome-plugin-view]")?.getAttribute("data-chrome-plugin-root"),
			"/own",
		);
		assert.deepEqual(page.errors, []);
	});

	// The reads made, each once (StrictMode replays a mount's effect: its first read is aborted and made again).
	const distinct = () => [...new Set(reads)].toSorted();
	const viewText = () => document.querySelector("[data-chrome-plugin-view]")?.textContent;

	it("parses and formats every address of the route table, and refuses anything else", () => {
		const polls = ids.plugin("acme.polls");
		const suite = ids.pluginPath("acme-suite/polls");
		const table: [readonly string[], PluginsRoute][] = [
			[[], { kind: "list" }],
			[["policy"], { kind: "policy" }],
			[["plugin", "acme.polls"], { kind: "view", id: { kind: "plugin", name: polls } }],
			[
				["plugin", "acme.polls", "topic", "getting-started"],
				{ kind: "topic", id: { kind: "plugin", name: polls }, topic: "getting-started" },
			],
			[["folder", "acme-suite/polls"], { kind: "view", id: { kind: "folder", path: suite } }],
			[
				["folder", "acme-suite/polls", "topic", "a1"],
				{ kind: "topic", id: { kind: "folder", path: suite }, topic: "a1" },
			],
			[["shadowed", "acme-suite/polls"], { kind: "view", id: { kind: "shadowed", path: suite } }],
			[
				["shadowed", "acme-suite/polls", "topic", "x"],
				{ kind: "topic", id: { kind: "shadowed", path: suite }, topic: "x" },
			],
		];
		for (const [segments, value] of table) {
			assert.deepEqual(pluginsRoute.parse(segments), { value, inner: [] }, segments.join("/"));
			assert.deepEqual(pluginsRoute.format(value), segments, segments.join("/"));
		}
		for (const bad of [
			["policy", "x"],
			["plugin"],
			["thing", "x"],
			["plugin", ""],
			["plugin", "x", "topic"],
			["plugin", "x", "topic", "Bad_Topic"],
			["plugin", "x", "page", "y"],
			["plugin", "x", "topic", "y", "z"],
		])
			assert.equal(pluginsRoute.parse(bad), undefined, bad.join("/"));
		// A Chord name with a slash travels as one segment of the address.
		assert.equal(
			pluginsPath({ kind: "view", id: { kind: "folder", path: suite } }),
			"/-/folder/acme-suite%2Fpolls?app=pi.chrome.plugins",
		);
	});

	it("opens a plugin's view from its row in one push, its texts read then and not for the list, Back to the list", async () => {
		plugins.set([named("polls", "acme.polls")]);
		file = async (_key, which) =>
			which.kind === "readme"
				? { kind: "text", text: "# Polls\n\nVotes in a *workspace*." }
				: which.kind === "changelog"
					? { kind: "text", text: "## [1.2.0]\n\n- Faster" }
					: { kind: "text", text: `Topic ${which.kind === "topic" ? which.topic : ""}` };
		topics = async () => ({ topics: [{ topic: "getting-started", bytes: 12, unshown: null }], more: false });
		details = async () => ({ ...NO_DETAILS, warnings: ["icon: unknown"], requires: [ids.plugin("pi.notes")] });
		const page = await open();
		await waitFor(() => assert.ok(document.querySelector('[data-chrome-plugin="polls"]') !== null));
		assert.deepEqual(reads, [], "nothing read for the list");
		const moves = page.log.moves.length;
		// A plugin with a switch: the row's press turns it, its ⋯ opens its view.
		await page.user.click(document.querySelector('[data-chrome-plugin="polls"]')!.closest("li")!.querySelector("a")!);
		const at = pluginsPath({ kind: "view", id: { kind: "plugin", name: ids.plugin("acme.polls") } });
		await waitFor(() => assert.equal(page.history.url, at));
		assert.deepEqual(page.log.moves.slice(moves), [{ kind: "push", to: at }], "one push");
		await waitFor(() => assert.ok(document.querySelector('[data-chrome-plugin-text="changelog"]') !== null));
		assert.equal(
			document.querySelector('[data-chrome-plugin-text="readme"] em')?.textContent,
			"workspace",
			"rendered",
		);
		assert.ok(viewText()?.includes("Title of polls"));
		assert.ok(viewText()?.includes("1.2.0"));
		assert.ok(document.querySelector("[data-chrome-plugin-warnings]")?.textContent?.includes("icon: unknown"));
		assert.ok(document.querySelector('[data-chrome-plugin-names="requires"]')?.textContent?.includes("pi.notes"));
		assert.deepEqual(distinct(), ["details polls", "file polls changelog", "file polls readme", "topics polls "]);
		// A topic opens its own address, "‹ <plugin>" goes up, Back goes back.
		await page.user.click(document.querySelector<HTMLElement>('[data-chrome-plugin-topic="getting-started"]')!);
		await waitFor(() =>
			assert.equal(
				document.querySelector('[data-chrome-plugin-text="topic"]')?.textContent,
				"Topic getting-started",
			),
		);
		page.back();
		await waitFor(() => assert.equal(page.history.url, at));
		page.back();
		await waitFor(() => assert.equal(page.history.url, LIST));
		await waitFor(() => assert.ok(document.querySelector('[data-chrome-plugin="polls"]') !== null));
		assert.deepEqual(page.errors, []);
	});

	for (const viewport of [DESKTOP, PHONE])
		it(`lands on a topic from a deep link, its way up the plugin's view, then the list (${viewport.phone ? "phone" : "desktop"})`, async () => {
			plugins.set([named("polls", "acme.polls")]);
			file = async (_key, which) => ({ kind: "text", text: which.kind === "topic" ? "Deep" : "Readme" });
			const id = { kind: "plugin", name: ids.plugin("acme.polls") } as const;
			const page = await open(pluginsPath({ kind: "topic", id, topic: "votes" }), viewport);
			await waitFor(() =>
				assert.equal(document.querySelector('[data-chrome-plugin-text="topic"]')?.textContent, "Deep"),
			);
			assert.deepEqual(distinct(), ["file polls votes"], "only the topic read");
			await page.user.click(document.querySelector<HTMLElement>("[data-chrome-plugin-up]")!);
			await waitFor(() => assert.equal(page.history.url, pluginsPath({ kind: "view", id })));
			await waitFor(() =>
				assert.equal(document.querySelector('[data-chrome-plugin-text="readme"]')?.textContent, "Readme"),
			);
			await page.user.click(document.querySelector<HTMLElement>("[data-chrome-plugin-up]")!);
			await waitFor(() => assert.equal(page.history.url, LIST));
			assert.deepEqual(page.errors, []);
		});

	it("counts a plugin's page errors on its row, its state loaded, and lists them on its view, the newest first", async () => {
		plugins.set([named("polls", "acme.polls")]);
		pageErrors.set([pageError(1, "polls"), pageError(2, "polls"), pageError(3, null)]);
		const page = await open();
		await waitFor(() =>
			assert.equal(
				document.querySelector('[data-chrome-plugin="polls"]')?.getAttribute("data-chrome-plugin-page-errors"),
				"2",
			),
		);
		const listedRow = document.querySelector('[data-chrome-plugin="polls"]');
		assert.equal(listedRow?.getAttribute("data-chrome-plugin-state"), "loaded", "it runs");
		assert.ok(listedRow?.closest("li")?.textContent?.includes("2 page errors"));
		await page.user.click(listedRow!.closest("li")!.querySelector("a")!);
		await waitFor(() => assert.ok(document.querySelector("[data-chrome-plugin-page-errors]") !== null));
		assert.deepEqual(
			[...document.querySelectorAll("[data-chrome-plugin-page-error]")].map((each) =>
				each.getAttribute("data-chrome-plugin-page-error"),
			),
			["2", "1"],
		);
		const newest = document.querySelector('[data-chrome-plugin-page-error="2"]')?.textContent ?? "";
		assert.ok(newest.includes("Row · web.tsx:2:5"), newest);
		assert.ok(newest.includes("3 times in 2 pages"), newest);
		assert.ok(newest.includes("From Ann (owner)"), newest);
		assert.ok(newest.includes("at Row (polls/web.tsx:2:5)"), newest);
		assert.deepEqual(page.errors, []);
	});

	// Mario: "‹ Home" took a person who came from a session to Home. Back goes where they came from, and the frame's
	// menu (the corner's, a phone's ☰) offers Home at both widths, also in an app on a phone's home screen.
	it("has no way up of its own from the list, at both widths", async () => {
		for (const viewport of [DESKTOP, PHONE]) {
			const shown = await open(LIST, viewport);
			await waitFor(() => assert.ok(document.querySelector("[data-chrome-plugins-list]") !== null));
			assert.ok(document.querySelector("[data-chrome-plugin-up]") === null);
			assert.deepEqual(shown.errors, []);
			page = undefined;
			await shown.close(context);
		}
	});

	it("tells anyone but an owner the app isn't available to them", async () => {
		await open(LIST, DESKTOP, false);
		await waitFor(() => assert.ok(document.querySelector("[data-things-not-available]") !== null));
		assert.ok(document.querySelector("[data-chrome-plugins]") === null);
	});

	it("checks a plugin again from its view: its texts read again once applied, a refusal in words with Apply", async () => {
		plugins.set([row("polls", { kind: "refused", reason: "plugin.json: version: missing" }, "/own", "Polls")]);
		const page = await open(pluginsPath({ kind: "view", id: { kind: "folder", path: ids.pluginPath("polls") } }));
		await waitFor(() => assert.ok(reads.includes("details polls")));
		const before = reads.filter((each) => each === "details polls").length;
		await page.user.click(document.querySelector<HTMLElement>("[data-chrome-plugin-check-again]")!);
		await waitFor(() => assert.ok(reads.filter((each) => each === "details polls").length > before, "read again"));
		assert.ok(reads.includes("recheck polls"));
		rechecked = { kind: "refused", why: "moved", plugins: [ids.pluginPath("polls")] };
		await page.user.click(document.querySelector<HTMLElement>("[data-chrome-plugin-check-again]")!);
		await waitFor(() =>
			assert.equal(
				document.querySelector('[data-chrome-plugin-check-refused="moved"]')?.textContent,
				"This plugin moved to another folder since it was applied: Apply delivers both.",
			),
		);
		assert.ok(document.querySelector("[data-chrome-plugin-check-apply]") !== null, "Apply offered");
		assert.deepEqual(page.errors, []);
	});

	it("offers no Check again on a copy Chord shadowed", async () => {
		plugins.set([
			row(
				"tally",
				{ kind: "shadowed", by: { kind: "row", plugin: ids.pluginPath("tally"), root: "/own" } },
				"/shared",
				"Tally",
			),
			named("tally", "acme.tally"),
		]);
		await open(pluginsPath({ kind: "view", id: { kind: "shadowed", path: ids.pluginPath("tally") } }));
		await waitFor(() => assert.ok(document.querySelector("[data-chrome-plugin-shadowed]") !== null));
		assert.ok(document.querySelector("[data-chrome-plugin-check-again]") === null);
	});

	it("moves a folder's address to its plugin's name in place once its row holds the name", async () => {
		const polls = ids.pluginPath("polls");
		plugins.set([row("polls", { kind: "refused", reason: "plugin.json: version: missing" }, "/own", "Polls")]);
		const folder = pluginsPath({ kind: "topic", id: { kind: "folder", path: polls }, topic: "votes" });
		const page = await open(folder);
		await waitFor(() => assert.ok(document.querySelector('[data-chrome-plugin-topic-view="votes"]') !== null));
		const moves = page.log.moves.length;
		const index = page.history.index;
		// Fixed: it holds its name now.
		plugins.set([named("polls", "acme.polls")]);
		const at = pluginsPath({ kind: "topic", id: { kind: "plugin", name: ids.plugin("acme.polls") }, topic: "votes" });
		await waitFor(() => assert.equal(page.history.url, at));
		assert.deepEqual(page.log.moves.slice(moves), [{ kind: "replace", to: at }], "in place");
		assert.equal(page.history.index, index, "no new entry");
		await waitFor(() => assert.ok(document.querySelector('[data-chrome-plugin-topic-view="votes"]') !== null));
		assert.deepEqual(page.errors, []);
	});

	// Astra, final review of ERNDL-1838: the third window was never asked while the second's call still answered.
	it("finds a plugin two windows past the rows loaded, the next asked once the call out answered", async () => {
		plugins.set(
			Array.from({ length: 401 }, (_, i) =>
				i === 400 ? named("p400", "acme.last") : row(`p${String(i).padStart(3, "0")}`),
			),
		);
		const first = Promise.withResolvers<void>();
		const waiting = Promise.withResolvers<void>();
		let calls = 0;
		afterMore = () => {
			calls += 1;
			if (calls > 1) return Promise.resolve();
			first.resolve();
			return waiting.promise;
		};
		const page = await open(pluginsPath({ kind: "view", id: { kind: "plugin", name: ids.plugin("acme.last") } }));
		await first.promise;
		// The second window is in while its call still answers: the page waits for it, then asks for the third.
		await new Promise<void>((turn) => setImmediate(turn));
		waiting.resolve();
		await waitFor(() =>
			assert.equal(
				document.querySelector("[data-chrome-plugin-view]")?.getAttribute("data-chrome-plugin-view"),
				"p400",
			),
		);
		assert.equal(calls, 2);
		assert.deepEqual(page.errors, []);
	});

	// Astra, final review of ERNDL-1838: the aborted read's error stood beside the new README.
	it("shows no failure of a read a row's change superseded", async () => {
		plugins.set([named("polls", "acme.polls")]);
		const waiting: ((text: PluginText) => void)[] = [];
		let held = true;
		file = (_key, which) =>
			which.kind !== "readme"
				? Promise.resolve({ kind: "none" })
				: held
					? new Promise((resolve) => {
							waiting.push(resolve);
						})
					: Promise.resolve({ kind: "text", text: "Current" });
		const page = await open(pluginsPath({ kind: "view", id: { kind: "plugin", name: ids.plugin("acme.polls") } }));
		await waitFor(() => assert.ok(waiting.length > 0));
		held = false;
		plugins.set([{ ...named("polls", "acme.polls"), warnings: 1 }]);
		await waitFor(() =>
			assert.equal(document.querySelector('[data-chrome-plugin-text="readme"]')?.textContent, "Current"),
		);
		for (const answer of waiting) answer({ kind: "text", text: "Obsolete" });
		await new Promise((turn) => setTimeout(turn, 50));
		assert.ok(document.querySelector("[data-chrome-plugin-failed]") === null, "no failure shown");
		assert.deepEqual(page.errors, []);
	});

	// Astra, recheck of ERNDL-1838's final review: a failed ask's Retry stood after the list ended, the row removed.
	it("says a plugin gone, not a failed ask, once the list ends after the ask failed", async () => {
		plugins.set(
			Array.from({ length: 201 }, (_, i) =>
				i === 200 ? named("p200", "acme.last") : row(`p${String(i).padStart(3, "0")}`),
			),
		);
		let calls = 0;
		beforeMore = async () => {
			calls += 1;
			throw new Error("unavailable");
		};
		const page = await open(pluginsPath({ kind: "view", id: { kind: "plugin", name: ids.plugin("acme.last") } }));
		await waitFor(() => assert.ok(document.querySelector("[data-chrome-plugin-retry]") !== null));
		// The row goes: the list loaded so far is all of it now.
		plugins.set(Array.from({ length: 200 }, (_, i) => row(`p${String(i).padStart(3, "0")}`)));
		await waitFor(() => assert.ok(document.querySelector("[data-chrome-plugin-gone]") !== null));
		assert.ok(document.querySelector("[data-chrome-plugin-retry]") === null);
		assert.equal(calls, 1);
		assert.deepEqual(page.errors, []);
	});

	it("finds a plugin past the rows loaded so far, and says one gone isn't here any more", async () => {
		plugins.set(
			Array.from({ length: 201 }, (_, i) =>
				i === 200 ? named("p200", "acme.last") : row(`p${String(i).padStart(3, "0")}`),
			),
		);
		const page = await open(pluginsPath({ kind: "view", id: { kind: "plugin", name: ids.plugin("acme.last") } }));
		await waitFor(() =>
			assert.equal(
				document.querySelector("[data-chrome-plugin-view]")?.getAttribute("data-chrome-plugin-view"),
				"p200",
			),
		);
		plugins.set([row("notes")]);
		await waitFor(() => assert.ok(document.querySelector("[data-chrome-plugin-gone]") !== null));
		assert.equal(document.querySelector("[data-chrome-plugin-gone] a")?.getAttribute("href"), LIST);
		assert.deepEqual(page.errors, []);
	});

	it("reads the texts again when its row changes, dropping an answer it no longer waits for", async () => {
		plugins.set([named("polls", "acme.polls")]);
		// Each README read waits until the case answers it.
		const waiting: ((text: PluginText) => void)[] = [];
		file = (_key, which) =>
			which.kind !== "readme"
				? Promise.resolve({ kind: "none" })
				: new Promise((resolve) => {
						waiting.push(resolve);
					});
		const page = await open(pluginsPath({ kind: "view", id: { kind: "plugin", name: ids.plugin("acme.polls") } }));
		await waitFor(() => assert.ok(waiting.length > 0));
		await waitFor(() => assert.ok(document.querySelector("[data-chrome-plugin-view]") !== null));
		const before = reads.length;
		const asked = waiting.length;
		// The row changes (its warnings): read again; the answers asked before, coming later, are not shown.
		plugins.set([{ ...named("polls", "acme.polls"), warnings: 1 }]);
		await waitFor(() => assert.ok(waiting.length > asked));
		waiting.at(-1)!({ kind: "text", text: "Second" });
		await waitFor(() =>
			assert.equal(document.querySelector('[data-chrome-plugin-text="readme"]')?.textContent, "Second"),
		);
		for (const answer of waiting.slice(0, asked)) answer({ kind: "text", text: "First" });
		await new Promise((turn) => setTimeout(turn, 50));
		assert.equal(document.querySelector('[data-chrome-plugin-text="readme"]')?.textContent, "Second");
		assert.deepEqual(
			[...new Set(reads.slice(before))].toSorted(),
			["details polls", "file polls changelog", "file polls readme", "topics polls "],
			"read once more",
		);
		assert.deepEqual(page.errors, []);
	});

	it("shows a failed read with Retry, which reads again", async () => {
		plugins.set([named("polls", "acme.polls")]);
		let fail = true;
		details = async () => {
			if (fail) throw new Error("the disk is gone");
			return NO_DETAILS;
		};
		file = async () => ({ kind: "text", text: "Readme" });
		const page = await open(pluginsPath({ kind: "view", id: { kind: "plugin", name: ids.plugin("acme.polls") } }));
		await waitFor(() => assert.ok(document.querySelector("[data-chrome-plugin-retry]") !== null));
		fail = false;
		await page.user.click(document.querySelector<HTMLElement>("[data-chrome-plugin-retry]")!);
		await waitFor(() =>
			assert.equal(document.querySelector('[data-chrome-plugin-text="readme"]')?.textContent, "Readme"),
		);
		assert.ok(document.querySelector("[data-chrome-plugin-retry]") === null);
		assert.deepEqual(page.errors, []);
	});

	it("says why a text isn't shown, with its size where known, and pages its topics", async () => {
		plugins.set([named("polls", "acme.polls")]);
		file = async (_key, which) =>
			which.kind === "readme"
				? { kind: "unshown", why: "too_large", bytes: 1_400_000 }
				: { kind: "unshown", why: "outside", bytes: null };
		topics = async (_key, after) =>
			after === null
				? { topics: [{ topic: "a", bytes: 1, unshown: null }], more: true }
				: { topics: [{ topic: "b", bytes: null, unshown: "not_utf8" }], more: false };
		const page = await open(pluginsPath({ kind: "view", id: { kind: "plugin", name: ids.plugin("acme.polls") } }));
		await waitFor(() =>
			assert.equal(
				document.querySelector('[data-chrome-plugin-unshown="readme"]')?.textContent,
				"Too large to show here (1.4 MB)",
			),
		);
		assert.equal(
			document.querySelector('[data-chrome-plugin-unshown="changelog"]')?.textContent,
			"Outside the plugin's folder",
		);
		await page.user.click(document.querySelector<HTMLElement>("[data-chrome-plugin-more-topics]")!);
		await waitFor(() =>
			assert.ok(document.querySelector('[data-chrome-plugin-topic="b"]')?.textContent?.includes("Not text")),
		);
		assert.ok(document.querySelector('[data-chrome-plugin-topic="a"]') !== null);
		assert.ok(document.querySelector("[data-chrome-plugin-more-topics]") === null);
		assert.ok(reads.includes("topics polls a"));
		assert.deepEqual(page.errors, []);
	});

	it("offers Apply with the server's count of what it would take, none when nothing is", async () => {
		// The count is the server's over every row and debt (`toApplyOf`): a page counts nothing of the rows it loaded.
		toApply.set(2);
		plugins.set([row("p200", { kind: "refused_running", reason: "no plugin.json" })]);
		await open();
		await waitFor(() =>
			assert.equal(document.querySelector("[data-chrome-plugins-apply]")?.textContent, "Apply 2 changes"),
		);
		toApply.set(0);
		await waitFor(() => assert.ok(document.querySelector("[data-chrome-plugins-apply]") === null, "no Apply"));
	});
	it("says in the last apply's sheet which installs it left: waiting for npm install, needing a restart of Pi", async () => {
		const page = await open();
		lastApply.set({
			seq: 7,
			appliedAt: epochOf(Date.UTC(2026, 11, 23)),
			steps: [],
			stopped: null,
			restartNeeded: [],
			comparison: { kind: "compared" },
			installs: {
				waiting: [ids.pluginPath("ana/one"), ids.pluginPath("ana/two")],
				restart: [ids.pluginPath("native")],
			},
		});
		const row = await waitFor(() => {
			const found = document.querySelector<HTMLElement>("[data-chrome-plugins-last-apply]");
			assert.ok(found !== null);
			return found;
		});
		await page.user.click(row);
		await waitFor(() =>
			assert.deepEqual(
				[
					document.querySelector("[data-chrome-plugins-installs-waiting]")?.textContent,
					document.querySelector("[data-chrome-plugins-installs-restart]")?.textContent,
				],
				["Waiting for npm install: ana/one, ana/two", "Needs a restart of Pi: native"],
			),
		);
		assert.deepEqual(page.errors, []);
	});

	it("says the owner's folders aren't loaded, and the device policy's file that says so", async () => {
		policy.set({ ownFolder: { on: false, origin: "/etc/pi/pi.json" }, change: { kind: "same" } });
		const page = await open();
		await waitFor(() =>
			assert.equal(
				document.querySelector("[data-chrome-plugins-own-folder]")?.textContent,
				"Your plugin folders (pi-roam paths: plugins) aren't loaded: set by device policy (/etc/pi/pi.json)",
			),
		);
		policy.set(NO_POLICY);
		await waitFor(() => assert.ok(document.querySelector("[data-chrome-plugins-own-folder]") === null));
		assert.deepEqual(page.errors, []);
	});

	it("needs a restart for base files, for the device policy, and for both, each listed apart", async () => {
		supervised.set(true);
		const page = await open();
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
		const page = await open();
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
		const page = await open();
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
	it("closes What changed's sheet with its history entry once no reason is left", async () => {
		// Nothing to apply: the restart's reason is the sheet's last.
		toApply.set(0);
		policy.set({ ...NO_POLICY, change: { kind: "changed", fields: ["deny"], origins: ["/etc/pi/pi.json"] } });
		const page = await open();
		const row = await waitFor(() => {
			const found = document.querySelector<HTMLElement>("[data-chrome-plugins-restart-row]");
			assert.ok(found !== null);
			return found;
		});
		const at = page.history.index;
		await page.user.click(row);
		await waitFor(() => assert.ok(document.querySelector("[data-chrome-plugins-restart-sheet]") !== null));
		policy.set(NO_POLICY);
		await waitFor(() => assert.ok(document.querySelector("[data-chrome-plugins-changes-sheet]") === null));
		await waitFor(() => assert.equal(page.history.index, at));
		assert.deepEqual(page.errors, []);
	});

	it("shows What changed on demand: each change an Apply would take and why, read again as it changes, and what a restart loads", async () => {
		toApply.set(2);
		marks.set({ ...MARKS, base: ["src/server.ts"] });
		plugins.set([listed("polls", "Polls", free(true), "yours")]);
		changes = [
			{ kind: "plugin", plugin: ids.pluginPath("polls"), name: ids.plugin("acme.polls"), why: ["files", "install"] },
			{ kind: "repository", repository: "npm-new", source: "npm:new" as PluginSourceKey },
		];
		const page = await open();
		const row = await waitFor(() => {
			const found = document.querySelector<HTMLElement>("[data-chrome-plugins-changes-row]");
			assert.ok(found !== null);
			return found;
		});
		assert.ok(row.textContent?.includes("2 changes"), row.textContent ?? "");
		// The top is Apply's and Restart's: above the groups.
		assert.ok(
			document
				.querySelector("[data-chrome-plugins-apply]")!
				.compareDocumentPosition(document.querySelector("[data-chrome-plugins-group]")!) &
				Node.DOCUMENT_POSITION_FOLLOWING,
		);
		assert.deepEqual(reads, [], "read only on demand");
		await page.user.click(row);
		const said = () =>
			[...document.querySelectorAll<HTMLElement>("[data-chrome-plugins-change]")].map((each) => [
				each.dataset.chromePluginsChange,
				each.textContent,
			]);
		await waitFor(() =>
			assert.deepEqual(said(), [
				["polls", "Pollsfiles changed · dependencies to install"],
				["repository:npm-new", "npm-newnew version installed"],
			]),
		);
		const restart = document.querySelector("[data-chrome-plugins-restart-sheet]");
		assert.ok(restart?.textContent?.includes("src/server.ts"), "what a restart loads, in the same sheet");
		// The same count, another change: read again.
		changes = [{ kind: "named", name: ids.plugin("acme.gone"), why: ["off"] }];
		plugins.set([listed("polls", "Polls", free(false), "yours")]);
		await waitFor(() => assert.deepEqual(said(), [["name:acme.gone", "acme.goneturning off"]]));
		page.back();
		await waitFor(() => assert.ok(document.querySelector("[data-chrome-plugins-changes-sheet]") === null));
		assert.deepEqual(page.errors, []);
	});

	it("titles a refused folder by its own manifest, also while its old code runs, never by the running page's title", async () => {
		plugins.set([row("team/notes", { kind: "refused_running", reason: "name reserved" }, "/own", "My copy")]);
		await open();
		await waitFor(() => assert.ok(document.querySelector("[data-chrome-plugin]") !== null));
		assert.ok(
			document.querySelector("[data-chrome-plugin]")?.textContent?.includes("My copy"),
			document.querySelector("[data-chrome-plugin]")?.textContent ?? "no row",
		);
	});
	it("says the server's status", async () => {
		status.set({ kind: "failed", count: 3 });
		toApply.set(2);
		await open();
		await waitFor(() =>
			assert.equal(document.querySelector("[data-chrome-plugins-status]")?.textContent, "3 plugins failed"),
		);
		assert.equal(document.querySelector("[data-chrome-plugins-apply]")?.textContent, "Apply 2 changes");
		status.set({ kind: "none" });
		await waitFor(() =>
			assert.equal(document.querySelector("[data-chrome-plugins-status]")?.textContent, "No changes pending"),
		);
	});

	/** Plugin `folder`'s switch (its row carries the switch's hooks), once drawn. */
	const switchOf = (folder: string) =>
		waitFor(() => {
			const found = document.querySelector<HTMLElement>(`[data-chrome-plugin="${folder}"]`);
			assert.ok(found !== null, `the row of ${folder}`);
			return found;
		});

	/** Plugin `folder`'s whole row: its title, its line, its switch and its ⋯. */
	const rowOf = async (folder: string) => (await switchOf(folder)).closest("li")!;

	describe("switches", () => {
		it("groups the rows by where they come from: a switch, a required row without one, a locked one disabled", async () => {
			plugins.set([
				listed("polls", "Polls", free(true), "yours"),
				listed("chrome", "Chrome", { kind: "required", why: { kind: "base" } }),
				listed("ports", "Ports", { kind: "locked", on: false, by: { kind: "file", origin: PI_JSON } }, "installed"),
				listed("notes", "Notes", free(true)),
			]);
			const page = await open();
			await switchOf("polls");
			assert.deepEqual(
				[...document.querySelectorAll<HTMLElement>("[data-chrome-plugins-group]")].map((group) => [
					group.dataset.chromePluginsGroup,
					[...group.querySelectorAll<HTMLElement>("[data-chrome-plugin]")].map(
						(each) => each.dataset.chromePlugin,
					),
				]),
				[
					["yours", ["polls", "ports"]],
					["earendil", ["chrome", "notes"]],
				],
			);
			assert.ok(
				document
					.querySelector("[data-chrome-plugins-sources]")!
					.compareDocumentPosition(document.querySelector("[data-chrome-plugins-group]")!) &
					Node.DOCUMENT_POSITION_FOLLOWING,
				"Add plugin and the update checks come before the groups",
			);
			assert.ok((await rowOf("notes")).textContent?.includes("What Notes does"), "a free row: its description");
			assert.ok((await rowOf("chrome")).textContent?.includes("Required"), "a required row says so");
			assert.ok((await rowOf("chrome")).querySelector('[role="switch"]') === null, "and has no switch");
			const ports = await rowOf("ports");
			assert.ok(ports.textContent?.includes("Set in pi.json"), "a locked row: what locks it");
			assert.equal(ports.querySelector('[role="switch"]')?.getAttribute("aria-disabled"), "true");
			assert.equal(
				document.querySelector('[data-chrome-plugin="chrome"]')?.closest("a")?.getAttribute("href"),
				pluginsPath({ kind: "view", id: { kind: "plugin", name: ids.plugin("acme.chrome") } }),
				"a required row: a link to its view",
			);
			await page.user.click(
				document.querySelector('[data-chrome-plugin="notes"]')!.closest("li")!.querySelector("a")!,
			);
			await waitFor(() =>
				assert.equal(
					document.querySelector("[data-chrome-plugin-view]")?.getAttribute("data-chrome-plugin-view"),
					"notes",
					"a switch's ⋯ opens its view",
				),
			);
			assert.deepEqual(sent, [], "the ⋯ switches nothing");
			assert.deepEqual(page.errors, []);
		});

		it("turns at once, Turning off… while its call is out, then the server's position", async () => {
			plugins.set([listed("polls", "Polls", free(true))]);
			let release: (answered: SwitchedAnswer) => void = () => {};
			answer = () =>
				new Promise((resolve) => {
					release = resolve;
				});
			const page = await open();
			const polls = await switchOf("polls");
			assert.equal(polls.getAttribute("aria-checked"), "true");
			try {
				await page.user.click(polls);
				await waitFor(() => assert.equal(polls.getAttribute("aria-checked"), "false", "off at once"));
				assert.ok((await rowOf("polls")).textContent?.includes("Turning off…"));
				assert.deepEqual(sent, [{ plugins: ["acme.polls"], on: false }]);
				plugins.set([listed("polls", "Polls", { kind: "free", on: false, from: "app" })]);
			} finally {
				release(DELIVERED);
			}
			await waitFor(() => assert.ok(!(polls.closest("li")?.textContent ?? "").includes("Turning off…")));
			assert.equal((await switchOf("polls")).getAttribute("aria-checked"), "false", "the server's position");
			assert.deepEqual(page.errors, []);
		});

		it("asks once for the plugins that need it: checked, them too; unchecked, the plugin alone", async () => {
			plugins.set([listed("files", "Files", free(true)), listed("notes", "Notes", free(true))]);
			answer = async (request) =>
				request.others === undefined && request.plugins.length === 1
					? { kind: "refused", refusals: [{ kind: "also", off: [ids.plugin("acme.notes")], on: [] }] }
					: DELIVERED;
			const page = await open();
			await page.user.click(await switchOf("files"));
			const confirm = await waitFor(() => {
				const found = document.querySelector<HTMLElement>("[data-chrome-plugins-also]");
				assert.ok(found !== null, "the question");
				return found;
			});
			assert.ok(confirm.textContent?.includes("Turn off Files?"));
			assert.ok(confirm.textContent?.includes("Also turn off Notes (they need it)"));
			assert.ok(confirm.textContent?.includes("Turn off 2 plugins"), "checked: the act counts them");
			page.back();
			await waitFor(() =>
				assert.ok(document.querySelector("[data-chrome-plugins-also]") === null, "Back closes it"),
			);
			await page.user.click(await switchOf("files"));
			await waitFor(() => assert.ok(document.querySelector("[data-chrome-plugins-also-row]") !== null));
			await page.user.click(document.querySelector<HTMLElement>("[data-chrome-plugins-also-row]")!);
			const alone = await waitFor(() => {
				const found = [...document.querySelectorAll<HTMLElement>("[data-chrome-plugins-also] button")].find(
					(button) => button.textContent === "Turn off Files",
				);
				assert.ok(found !== undefined, "unchecked: the plugin alone");
				return found;
			});
			await page.user.click(alone);
			await waitFor(() =>
				assert.deepEqual(sent.at(-1), { plugins: ["acme.files"], on: false, others: "leave" }, "others left"),
			);
			assert.deepEqual(page.errors, []);
		});

		it("says a refusal in the row's line", async () => {
			plugins.set([listed("search", "Search", free(false))]);
			answer = async () => ({
				kind: "refused",
				refusals: [
					{
						kind: "blocked",
						plugin: ids.plugin("acme.search"),
						through: [ids.plugin("acme.folders")],
						reason: { kind: "missing" },
					},
				],
			});
			const page = await open();
			await page.user.click(await switchOf("search"));
			await waitFor(async () =>
				assert.ok((await rowOf("search")).textContent?.includes("acme.folders can't be switched: not installed.")),
			);
			assert.equal((await switchOf("search")).getAttribute("aria-checked"), "false", "the guess dropped");
			assert.deepEqual(page.errors, []);
		});

		it("shows a plugin's switch in its own view: what locks it, and turning a free one", async () => {
			plugins.set([
				listed("ports", "Ports", { kind: "locked", on: false, by: { kind: "file", origin: PI_JSON } }),
				listed("polls", "Polls", free(true)),
			]);
			const view = (name: string) => pluginsPath({ kind: "view", id: { kind: "plugin", name: ids.plugin(name) } });
			const page = await open(view("acme.ports"));
			const locked = await waitFor(() => {
				const found = document.querySelector<HTMLElement>('[data-chrome-plugin-switch="ports"]');
				assert.ok(found !== null, "the locked plugin's switch in its view");
				return found;
			});
			assert.equal(locked.getAttribute("aria-disabled"), "true");
			assert.ok(locked.closest("li")?.textContent?.includes("Set in pi.json"), "what locks it, in its line");
			navigate(view("acme.polls"));
			const turning = await waitFor(() => {
				const found = document.querySelector<HTMLElement>('[data-chrome-plugin-switch="polls"]');
				assert.ok(found !== null, "the free plugin's switch in its view");
				return found;
			});
			assert.equal(turning.closest("li")?.textContent, "Enabled", "the header alone describes the plugin");
			await page.user.click(turning);
			await waitFor(() => assert.deepEqual(sent, [{ plugins: ["acme.polls"], on: false }], "turned from its view"));
			assert.deepEqual(page.errors, []);
		});
	});
});

/** The Pi's file. */
const PI_JSON = { kind: "file", path: "/home/ana/.config/pi/server/default/pi.json" } as const;
