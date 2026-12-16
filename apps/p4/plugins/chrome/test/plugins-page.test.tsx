// The owner's Plugins app on page stand-ins (`plugins-page.tsx`, `plugin-view.tsx`, `plugins-route.ts`), drawn at its
// address as the page root draws it, the owner's `pi.control.plugins` served by the test. Its addresses: each row of
// the route table parsed and formatted; a row a link to its plugin's view, one push, Back to the list; a deep link to a
// topic lands on it, "‹" goes up a step; a folder whose row holds a name moves to the name's address in place; a row
// past the first rows loaded is found by loading more; a plugin gone while its view shows says so. The view's texts:
// README, Changelog and topics (paged) read when it shows, again when its row changes, an older answer dropped, a
// failure shown with Retry; why a text isn't shown, with its size where known; nothing read for the list. A plugin is
// named by its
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
	type PluginText,
} from "@earendil-works/p4/v1";
import {
	ControlPlugins,
	FailingOrder,
	type PluginDetails,
	type PluginEntry,
	PluginEntryOrder,
	type PluginEntryState,
	type PluginFileRef,
	type PluginRowKey,
	type PluginsStatus,
	ProblemOrder,
	type TopicRow,
} from "@earendil-works/p4/v1/control";
import { DESKTOP, ids, PHONE } from "@earendil-works/p4/v1/testing";
import {
	type PageStandIns,
	pageStandIns,
	type StandIn,
	standInRows,
	standInValue,
} from "@earendil-works/p4/v1/testing/page";
import { appView, PageView, PluginTexts, ShapesIcon, usePageView } from "@earendil-works/p4/v1/web";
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
	let page: PageStandIns | undefined;
	const plugins = standInRows("plugins", PluginEntryOrder, []);
	const problems = standInRows("problems", ProblemOrder, []);
	const failing = standInRows("failing", FailingOrder, []);
	const status = standInValue<PluginsStatus>({ kind: "changed", count: 1 });
	const marks = standInValue<PluginMarks>(MARKS);
	const policy = standInValue<PluginsPolicy>(NO_POLICY);
	const supervised = standInValue<boolean>(false);
	// What the view's reads answer, per case; each read recorded as `<method> <Chord name> <what>`.
	let reads: string[] = [];
	let details: (key: PluginRowKey) => Promise<PluginDetails> = async () => NO_DETAILS;
	let file: (key: PluginRowKey, file: PluginFileRef) => Promise<PluginText> = async () => ({ kind: "none" });
	let topics: (key: PluginRowKey, after: string | null) => Promise<{ topics: TopicRow[]; more: boolean }> =
		async () => ({
			topics: [],
			more: false,
		});

	beforeEach(() => {
		status.set({ kind: "changed", count: 1 });
		plugins.set([row("notes"), row("polls"), row("team/notes", { kind: "loaded" }, "/p4/plugins", "Notes")]);
		marks.set(MARKS);
		policy.set(NO_POLICY);
		supervised.set(false);
		reads = [];
		details = async () => NO_DETAILS;
		file = async () => ({ kind: "none" });
		topics = async () => ({ topics: [], more: false });
	});

	/** The page opened at `address` (the list by default), drawing it. */
	const open = async (address = LIST, viewport = DESKTOP): Promise<PageStandIns> => {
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
							marks: marks.watch(self),
							lastApply: constant(null),
							supervised: supervised.watch(self),
							policy: policy.watch(self),
							apply: async () => ({ seq: 1 }),
							restart: async () => ({}),
							switch: async () => ({ kind: "delivered", switched: [], sources: [], record: null }),
							more: (ctx) => listed.more(ctx),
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
				as: { person: ids.person("anna"), name: "Anna", owner: true },
				tree: { workspace: pi, kind: ids.kind("pi.things.pi"), name: "Root" },
				// German texts of the page's own words and of the built-ins, for a reader asking for German.
				builtIns: ["things", "translations-de"],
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
				serve: [plugins, problems, failing, served],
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
		await page.user.click(document.querySelector<HTMLElement>('[data-chrome-plugin="polls"]')!);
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

	it("offers Apply for every change, also one past the rows loaded so far", async () => {
		plugins.set(
			Array.from({ length: 201 }, (_, i) =>
				row(`p${String(i).padStart(3, "0")}`, i === 200 ? { kind: "changed" } : { kind: "loaded" }),
			),
		);
		await open();
		await waitFor(() => assert.ok(document.querySelector("[data-chrome-plugins-more]") !== null));
		assert.ok(
			document.querySelector("[data-chrome-plugins-apply]") !== null,
			document.querySelector("[data-chrome-plugins-status]")?.textContent ?? "no status",
		);
	});
	it("offers Apply for a changed folder whatever its verdict: a refused one that still runs", async () => {
		plugins.set([row("p200", { kind: "refused_running", reason: "no plugin.json" })]);
		await open();
		await waitFor(() => assert.ok(document.querySelector("[data-chrome-plugin]") !== null));
		assert.ok(
			document.querySelector("[data-chrome-plugins-apply]") !== null,
			document.querySelector("[data-chrome-plugins-status]")?.textContent ?? "no status",
		);
	});
	it("says the owner's folders aren't loaded, and the device policy's file that says so", async () => {
		policy.set({ ownFolder: { on: false, origin: "/etc/pi/pi.json" }, change: { kind: "same" } });
		const page = await open();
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
	it("closes Restart needed's sheet with its history entry once no reason is left", async () => {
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
		await waitFor(() => assert.ok(document.querySelector("[data-chrome-plugins-restart-sheet]") === null));
		await waitFor(() => assert.equal(page.history.index, at));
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
	it("says the server's status, and counts Apply over the marks: each plugin changed or needing install once", async () => {
		status.set({ kind: "failed", count: 3 });
		marks.set({
			dirty: [ids.pluginPath("a"), ids.pluginPath("b")],
			install: [ids.pluginPath("b")],
			set: true,
			base: [],
		});
		await open();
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
