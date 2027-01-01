// The base's plugin sources (`ServerRuntime.plugins.sources`) as a control plugin test drives them: the list it sets,
// stagings answered from a table it fills (with what an install of a request brings along), every submission, discard
// and check recorded, each submission answered by the case (applied with no record by default); the switches asked of
// the change queue recorded, each delivered.

import type { Artifact, ChangeAnswer, PluginName, PluginSourceKey, UpdateCheck } from "@earendil-works/pi-roam/v1";
import type {
	ListedSource,
	PluginChange,
	PluginSources,
	RequiredSource,
	SourceChange,
	SourcesListing,
	Staged,
	StagedInstall,
	StageResult,
	Submitted,
} from "@earendil-works/pi-roam/v1/server";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { FollowedValue } from "../../../test/followed.ts";

/** A source of the list: `source` as listed by the app, current, ready, running `running`, unless `fields` say. */
export function listedSource(source: string, fields: Partial<ListedSource> = {}): ListedSource {
	return {
		source: source as PluginSourceKey,
		label: source,
		request: source,
		layer: "app",
		listedIn: null,
		generation: null,
		shadows: [],
		pinned: false,
		admitted: true,
		case: "current",
		running: { kind: "npm", name: source.replace(/^npm:/, ""), version: "1.0.0" },
		wanted: null,
		pending: null,
		revision: 1,
		boundary: [],
		repository: `npm-${source.replace(/^npm:/, "").replace(/[^a-z0-9]+/g, "-")}-aaaaaaaaaaaaa`,
		state: { kind: "ready" },
		...fields,
	};
}

/** A staged npm source `source` at `version`, its one plugin `plugin` requiring `requires`. */
export function stagedSource(
	source: string,
	version: string,
	plugin: string,
	requires: readonly string[] = [],
	offered: readonly string[] = [],
): Staged {
	const name = source.replace(/^npm:/, "");
	return {
		kind: "staged",
		source: source as PluginSourceKey,
		request: source,
		label: source,
		artifact: { kind: "npm", name, version },
		link: `npm-${name}-aaaaaaaaaaaaa`,
		copy: `copy-${name}-${version}`,
		plugins: [stagedPlugin(name, plugin, version, requires)],
		peers: [],
		offered: offered as PluginName[],
		// Staged against the record `listedSource` lists by default.
		against: { generation: undefined, revision: 1 },
		warnings: [],
		external: false,
		pinned: false,
	};
}

/** A staged plugin named `plugin` under link `npm-<name>-…`. */
function stagedPlugin(
	name: string,
	plugin: string,
	version: string,
	requires: readonly string[],
): Staged["plugins"][number] {
	const link = `npm-${name}-aaaaaaaaaaaaa`;
	return {
		path: "",
		chordName: link,
		dir: `/copies/${name}`,
		facets: ["server"],
		manifest: {
			name: plugin as PluginName,
			version,
			title: plugin,
			description: `The ${plugin} plugin.`,
			icon: null,
			requires: requires as PluginName[],
			default: "on",
		},
		requires: requires as PluginName[],
		plugin: {
			name: link,
			dir: `/copies/${name}`,
			root: "/scratch",
			repo: `/copies/${name}`,
			required: false,
			layout: "directory",
			facets: {},
			package: undefined,
		},
	};
}

/** The base's plugin sources as a test drives them, and what was asked of them. */
export class SourcesBase {
	readonly listing = new FollowedValue<SourcesListing>({ kind: "ready", sources: [], updateChecks: null });
	/** What a staging of a request (with its exact target, if given) answers: by the request. */
	readonly stagings = new Map<string, StageResult>();
	/** What an install of a request brings along: by the request (nothing where none is set). */
	readonly brings = new Map<string, readonly RequiredSource[]>();
	/** What an install notes of what comes with it. */
	notes: readonly string[] = [];
	/** The plugins the staged updates take away. */
	gone: readonly PluginName[] = [];
	/** What a check of a source answers: by the source. */
	readonly checks = new Map<string, UpdateCheck>();
	readonly asked: {
		readonly stages: { readonly request: string; readonly target: Artifact | undefined }[];
		readonly submits: (readonly SourceChange[])[];
		readonly discards: Staged[];
		readonly checks: PluginSourceKey[];
		readonly changes: PluginChange[];
	} = { stages: [], submits: [], discards: [], checks: [], changes: [] };
	/** What a submission answers: every change applied, each with the outcome `outcome` makes of it. */
	answer: (changes: readonly SourceChange[]) => Submitted = (changes) => ({
		changes: changes.map((change) => ({
			source: change.kind === "remove" || change.kind === "follow" ? change.source : change.staged.source,
			label: change.kind === "remove" || change.kind === "follow" ? change.source : change.staged.label,
			outcome:
				change.kind === "add"
					? { kind: "installed", artifact: change.staged.artifact }
					: change.kind === "remove"
						? { kind: "removed" }
						: { kind: "retried", artifact: change.staged?.artifact ?? null },
		})),
		rollout: { kind: "applied", record: null },
		restartNeeded: false,
	});

	/** The `PluginSources` over this test's values. */
	readonly sources: PluginSources = {
		listed: this.listing.attach,
		request: (text) =>
			text.startsWith("npm:")
				? { kind: "request", source: text as PluginSourceKey, label: text, request: text }
				: { kind: "refused", why: `"${text}" is no plugin source` },
		stage: async (request, target) => {
			this.asked.stages.push({ request, target });
			return this.stagings.get(request) ?? { kind: "failed", why: `${request}: not staged in this test` };
		},
		stageInstall: async (request, ctx) => {
			const asked = await this.sources.stage(request, undefined, ctx);
			return asked.kind === "staged" ? this.#whole(asked, undefined) : asked;
		},
		stageUpdate: async (source, target, ctx) => {
			const listing = this.listing.value;
			const listed = listing.kind === "ready" ? listing.sources.find((each) => each.source === source) : undefined;
			if (listed === undefined) return { kind: "refused", why: `${source} is not listed` };
			const asked = await this.sources.stage(listed.request, target, ctx);
			if (asked.kind !== "staged") return asked;
			if (JSON.stringify(asked.artifact) !== JSON.stringify(listed.running))
				return this.#whole(asked, listed.running);
			await this.sources.discard(asked, ctx);
			return { kind: "current" };
		},
		install: async ({ asked, from, required }, turnOn) => {
			const changes: readonly SourceChange[] = [
				from === undefined ? { kind: "add", staged: asked, turnOn } : { kind: "update", staged: asked },
				...required.map(({ kind, staged }) =>
					kind === "add" ? { kind, staged, turnOn: [] } : ({ kind, staged } as const),
				),
			];
			this.asked.submits.push(changes);
			return this.answer(changes);
		},
		submit: async (changes) => {
			this.asked.submits.push(changes);
			return this.answer(changes);
		},
		discard: async (staged) => {
			this.asked.discards.push(staged);
		},
		check: async (source) => {
			this.asked.checks.push(source);
			return this.checks.get(source) ?? { kind: "current" };
		},
	};

	/** `asked` (an update's, of a source running `from`) as an install with what the test says it brings. */
	#whole(asked: Staged, from: StagedInstall["from"]): StagedInstall {
		const required = this.brings.get(asked.request) ?? [];
		return {
			kind: "install",
			asked,
			from,
			required,
			sources: [asked, ...required.map(({ staged }) => staged)],
			gone: from === undefined ? [] : this.gone,
			offered: asked.offered,
			switches: [],
			notes: this.notes,
		};
	}

	/** The change queue's `change` (`ServerRuntime.plugins.change`): recorded; a switch delivered as asked. */
	readonly change = async (change: PluginChange): Promise<ChangeAnswer> => {
		this.asked.changes.push(change);
		const switched =
			change.kind === "switch"
				? change.request.plugins.map((plugin) => ({ plugin: ids.plugin(plugin), on: change.request.on }))
				: [];
		return { kind: "delivered", switched, sources: [], record: null };
	};

	/** Lists `sources` (ready), with the Pi file's `updateChecks` if given. */
	list(sources: readonly ListedSource[], updateChecks: { value: boolean; setIn: string } | null = null): void {
		this.listing.set({ kind: "ready", sources: [...sources], updateChecks });
	}
}
