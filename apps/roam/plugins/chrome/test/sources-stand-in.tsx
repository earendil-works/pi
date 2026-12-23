// The owner's `pi.control.plugins` on page stand-ins for the Plugins page's source parts (`add-plugin.tsx`,
// `source-section.tsx`): plugins, sources and the update checks' schedule the case sets; every source method's call
// recorded and answered by the case (`answers`), nothing changed by default; a plugin's CHANGELOG the case's
// (`changelogs`); the Plugins app opened at an address (`openPlugins`), registered from its source as the chrome does.

import {
	allow,
	type Context,
	constant,
	defineFacet,
	NO_TIME,
	type PluginMarks,
	type PluginName,
	type PluginPath,
	type PluginText,
} from "@earendil-works/pi-roam/v1";
import {
	ControlPlugins,
	FailingOrder,
	type InstallAnswer,
	PageErrorOrder,
	type PluginDetails,
	type PluginEntry,
	PluginEntryOrder,
	ProblemOrder,
	type SourcePreview,
	type SourceRow,
	SourceRowOrder,
	type SourcesChanged,
	type UpdatesState,
} from "@earendil-works/pi-roam/v1/control";
import { DESKTOP, ids, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import {
	type PageStandIns,
	pageStandIns,
	type StandIn,
	standInRows,
	standInValue,
} from "@earendil-works/pi-roam/v1/testing/page";
import { appView, PageView, ShapesIcon, usePageView } from "@earendil-works/pi-roam/v1/web";
import { PluginsApp } from "../contract.web.ts";
import { messages } from "../messages.ts";
import { PluginsAppView } from "../plugins-page.tsx";
import { pluginsPath, pluginsRoute } from "../plugins-route.ts";

/** A plugin's details where no case asks for them. */
const NO_DETAILS: PluginDetails = {
	warnings: [],
	requires: [],
	needs: [],
	neededBy: [],
	docs: { readme: false, changelog: false },
	folder: "",
};

/** A source change that changed nothing. */
export const NOTHING_CHANGED: SourcesChanged = {
	kind: "changed",
	sources: [],
	neededBy: [],
	rollout: { kind: "none" },
	restartNeeded: false,
};

/** The schedule before any check ran: automatic, set by no file. */
export const NEVER_CHECKED: UpdatesState = { lastRunAt: NO_TIME, automatic: true, setIn: null, running: false };

/** A source method's call as the stand-in recorded it. */
export type SourceCall = { readonly method: string; readonly args: unknown };

/** What the case answers each source method with. */
export type SourceAnswers = {
	lookUp: (args: { readonly source: string }) => Promise<SourcePreview>;
	cancel: (args: { readonly ticket: string }) => Promise<Record<string, never>>;
	install: (args: { readonly ticket: string; readonly turnOn: readonly string[] }) => Promise<InstallAnswer>;
	removeSource: () => Promise<SourcesChanged>;
	update: () => Promise<SourcesChanged>;
	retrySource: () => Promise<SourcesChanged>;
	checkUpdates: () => Promise<SourceRow[]>;
};

/** A running plugin `plugin` (its folder) declared `name`, titled `title`. */
export function pluginEntry(plugin: string, name: string, title: string): PluginEntry {
	return {
		plugin: plugin as PluginPath,
		root: "/data/plugin-sources",
		origin: "installed",
		rootRequired: false,
		manifest: { name: ids.plugin(name), version: "1.2.0", title, description: "x", icon: null },
		warnings: 0,
		needs: 0,
		state: { kind: "loaded" },
		switch: { kind: "free", on: true, from: "default" },
	};
}

/** An npm source `label` (its key the same), added here, ready, running 1.2.0, holding `plugins`. */
export function sourceRow(label: string, plugins: readonly string[], fields: Partial<SourceRow> = {}): SourceRow {
	const name = label.replace(/^npm:/, "");
	return {
		source: label as SourceRow["source"],
		label,
		listing: { layer: "app", file: null, shadows: [] },
		pinned: false,
		running: { kind: "npm", name, version: "1.2.0" },
		wanted: null,
		repository: `npm-${name.replace(/\W/g, "")}-aaaaaaaaaaaaa`,
		plugins: plugins.map((each) => ids.plugin(each)),
		boundary: [],
		state: { kind: "ready" },
		update: null,
		...fields,
	};
}

/** The marks with nothing changed. */
const NO_MARKS: PluginMarks = { dirty: [], install: [], restart: [], set: true, base: [] };

/** The stand-in: its lists and values the case sets, the calls it recorded, the answers it gives. */
export function sourcesStandIn() {
	const plugins = standInRows("plugins", PluginEntryOrder, []);
	const sources = standInRows("sources", SourceRowOrder, []);
	const problems = standInRows("problems", ProblemOrder, []);
	const failing = standInRows("failing", FailingOrder, []);
	const pageErrors = standInRows("page-errors", PageErrorOrder, []);
	const updates = standInValue<UpdatesState>(NEVER_CHECKED);
	const calls: SourceCall[] = [];
	// Each plugin's CHANGELOG by its folder (none where the case sets none).
	const changelogs = new Map<string, PluginText>();
	const answers: SourceAnswers = {
		lookUp: async () => ({ kind: "refused", why: "no answer set" }),
		cancel: async () => ({}),
		install: async () => ({ kind: "refused", why: "no answer set" }),
		removeSource: async () => NOTHING_CHANGED,
		update: async () => NOTHING_CHANGED,
		retrySource: async () => NOTHING_CHANGED,
		checkUpdates: async () => [],
	};
	/** Records `method`'s call, then answers it with `answer`. */
	const recorded =
		<A, T>(method: string, answer: (args: A) => Promise<T>) =>
		async (args: A) => {
			calls.push({ method, args });
			return answer(args);
		};
	const served: StandIn = {
		serve: (host) =>
			host.serve(
				ControlPlugins,
				(_params, _principal, _admitted, self) => ({
					status: constant({ kind: "none" }),
					plugins: plugins.list(self, "plugins").value,
					problems: problems.list(self, "problems").value,
					failing: failing.list(self, "failing").value,
					pageErrors: pageErrors.list(self, "page-errors").value,
					marks: constant(NO_MARKS),
					lastApply: constant(null),
					supervised: constant(false),
					policy: constant({ ownFolder: { on: true, origin: null }, change: { kind: "same" } }),
					sources: sources.list(self, "sources").value,
					updates: updates.watch(self),
					apply: async () => ({ seq: 1 }),
					restart: async () => ({}),
					switch: async () => ({ kind: "delivered", switched: [], sources: [], record: null, states: [] }),
					toApply: constant(0),
					recheck: async () => ({ kind: "applied", seq: 1 }),
					changes: async () => [],
					more: async () => null,
					details: async () => NO_DETAILS,
					file: async ({ plugin, file }) =>
						file.kind === "changelog" ? (changelogs.get(plugin) ?? { kind: "none" }) : { kind: "none" },
					topics: async () => ({ topics: [], more: false }),
					lookUp: recorded("lookUp", (args) => answers.lookUp(args)),
					cancel: recorded("cancel", (args: { readonly ticket: string }) => answers.cancel(args)),
					install: recorded("install", (args) => answers.install(args)),
					removeSource: recorded("removeSource", () => answers.removeSource()),
					update: recorded("update", () => answers.update()),
					retrySource: recorded("retrySource", () => answers.retrySource()),
					checkUpdates: recorded("checkUpdates", () => answers.checkUpdates()),
					setAutomatic: recorded("setAutomatic", async (args: { readonly on: boolean }) => {
						updates.set({ ...updates.value, automatic: args.on });
						return {};
					}),
				}),
				{ admit: () => constant(allow({})) },
			),
	};
	return {
		plugins,
		sources,
		updates,
		calls,
		answers,
		changelogs,
		serve: [plugins, sources, problems, failing, pageErrors, served],
	};
}

/** The stand-in's world (see `sourcesStandIn`). */
export type SourcesStandIn = ReturnType<typeof sourcesStandIn>;

/** The Plugins list's address. */
export const PLUGINS_LIST = pluginsPath({ kind: "list" });

/** The address of the plugin view of the plugin declared `name`. */
export function pluginViewAt(name: string): string {
	return pluginsPath({ kind: "view", id: { kind: "plugin", name: name as PluginName } });
}

/** The page drawing the address, as the page root does. */
function Page() {
	return <PageView current page={usePageView()} />;
}

/** The Plugins app at `address`, signed in as an owner, on `stand`'s `pi.control.plugins`. */
export async function openPlugins(
	stand: SourcesStandIn,
	context: Context,
	address = PLUGINS_LIST,
	viewport: Viewport = DESKTOP,
): Promise<PageStandIns> {
	const page = await pageStandIns(
		{
			as: { person: ids.person("anna"), name: "Anna", owner: true },
			tree: { workspace: ids.workspace("pi"), kind: ids.kind("pi.things.pi"), name: "Root" },
			builtIns: ["things"],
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
			],
			serve: stand.serve,
			address,
			viewport,
		},
		context,
	);
	page.render(<Page />);
	return page;
}
