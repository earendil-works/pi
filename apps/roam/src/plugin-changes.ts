// The one ordering point for what runs (target §21, "On and off"): a switch, a plugin source's publication and Apply,
// one at a time, each to settlement once its turn came, in the server's own context; the caller's context bounds only
// its wait. It keeps what committed changes owe, apart from the plugins' pending edits (in memory: a restart pays
// everything, as the start loads what is listed), paid only by a rollout that delivered it.
//
// A switch is checked whole against the plugins listed now (`proposalFor`, and each named plugin's scope: a name two
// folders claim, or whose folder moved, is refused), then written (the selection store, then the selection's inputs:
// the next discovery chooses by them), and each named plugin whose wanted state differs from what runs is owed: its
// removal (some kind runs its folder) or its start (no kind runs all its facets). An owed plugin is paid when, after a
// rollout, no kind runs its folder (off), or every kind of its facets runs its folder and none of them failed to build
// (on: a kind no host runs yet starts with it). A named plugin the installed discovery chose otherwise, or one a rollout
// (Apply's too) shipped without reaching every host of a kind, is owed as well: the next host of a kind starts with
// Chord's set, which neither the record of what runs nor a later discovery tells.
//
// Check again (`recheck`) takes its turn too: a targeted apply of one folder and the folders claiming its name.
//
// A change's rollout is a targeted apply (`Applying.applyOnly`, recorded as `ApplyRecord.scope`): it builds and removes
// only what is owed (the owed plugins' folders, every plugin under an owed repository), no other pending edit; Apply
// ships everything and pays what it delivered too. A published repository is paid by a rollout that stopped at no
// step and delivered every plugin under it (its Chord names `<repository>` and `<repository>/…`): each facet of theirs
// it built is a script that reached every host of its kind (the rollout's evidence, `deliveryOf`; a failed build is
// never paid, also where no host of its kind runs), and no kind still runs one of theirs it removed or rebuilt without
// that kind (the applied record after the rollout: a kind keeps an old facet where its step failed).

import { awaitWithContext, type Context } from "@earendil-works/chord/context";
import type {
	ApplyRecord,
	ApplyScope,
	ChangeAnswer,
	PluginName,
	PluginOnOff,
	PluginPath,
	PluginRow,
	PluginRowKey,
	PluginSourceKey,
	PluginSwitch,
	RecheckAnswer,
	SourceOutcomeEntry,
	SwitchRefusal,
	SwitchRequest,
} from "@earendil-works/pi-roam/v1";
import type {
	ApplyResult,
	OwedState,
	PluginChange,
	PublishChange,
	SettledAnswer,
	SwitchProjection,
} from "@earendil-works/pi-roam/v1/server";
import type { ConfigGeneration } from "./api/v1/shared/config-layer.ts";
import { pluginNameProblem } from "./api/v1/shared/plugin.ts";
import type { AppliedIdentity, AppliedPlugins } from "./applied-plugins.ts";
import type { AppliedRollout, Applying, RolloutEvidence } from "./applying.ts";
import { type CaptureRefusal, capture, targetWords, withCaptured } from "./captured-identity.ts";
import { FollowedValue } from "./followed-value.ts";
import { sameManifest } from "./observed-plugins.ts";
import { sameRequiresFrom } from "./plugin-manifest.ts";
import type { PluginRows } from "./plugin-rows.ts";
import {
	chosenPlugins,
	type FileSwitches,
	proposalFor,
	requiredOfRows,
	selected,
	selectionOf,
} from "./plugin-switches.ts";
import { recheck } from "./recheck.ts";
import type { SelectionHook } from "./selection-hook.ts";

/**
 * What the queue works with once the plugins loaded: the apply path, the record of what each kind runs, the judged
 * rows, the selection's inputs (read and changed), and the selection store's write.
 */
export type Loaded = {
	readonly applying: Pick<Applying, "apply" | "applyOnly">;
	readonly applied: Pick<AppliedPlugins, "value">;
	readonly rows: () => PluginRows;
	readonly selection: Pick<SelectionHook, "inputs" | "switched" | "filed">;
	/** Writes `switches` to the selection store, one transaction. */
	readonly write: (switches: readonly PluginOnOff[], context: Context) => Promise<void>;
};

/**
 * A `pi.json` generation as its turn takes it: its generation, the Pi's on and off lists, and its report of their
 * entries against each listed plugin's switch then.
 */
export type FileTurn = {
	readonly generation: ConfigGeneration;
	readonly file: FileSwitches;
	readonly report: (switches: ReadonlyMap<PluginName, PluginSwitch>) => void;
};

/** What an answer says of the change itself: the switches it wrote, each source's outcome. */
type Answered = { readonly switched: PluginOnOff[]; readonly sources: SourceOutcomeEntry[] };

/** The plugins chosen before and after an apply whose manifest changed with it. */
function changedManifests(before: PluginRows, after: PluginRows): PluginName[] {
	return after.all.flatMap((row) => {
		const { verdict, manifest } = row;
		if (verdict.kind !== "chosen" || manifest === null) return [];
		const earlier = before.byName(manifest.name);
		if (earlier === undefined || earlier.manifest === null) return [];
		const same =
			sameManifest(earlier.manifest, manifest) &&
			sameRequiresFrom(before.requiresFrom(earlier), after.requiresFrom(row));
		return same ? [] : [manifest.name];
	});
}

/** The base's changes of what runs, one at a time. */
export class PluginChanges {
	/** The server's own context: a change runs in it from its turn on, and its close ends what waits. */
	readonly #own: Context;
	/** What committed changes still owe, followed (`ServerRuntime.plugins.owed`). */
	readonly owed = new FollowedValue<OwedState>({ plugins: {}, repositories: [] });
	/**
	 * Each listed plugin's switch from the selection's inputs now, whatever is owed or delivered, followed
	 * (`ServerRuntime.plugins.projection`): published at each commit and each installed discovery.
	 */
	readonly projection = new FollowedValue<SwitchProjection>([]);
	/** Whether a change of what runs has its turn now, its rollout with it, followed (`PluginRollout`). */
	readonly changing = new FollowedValue<boolean>(false);
	/** What the queue works with, once the plugins loaded. */
	#loaded: Loaded | undefined;
	/** The last `pi.json` generation a turn took: the same one is not taken twice, and each discovery reports it again. */
	#file: FileTurn | undefined;
	/**
	 * The plugins (Chord names) a rollout shipped and didn't deliver to every host of a kind: Chord's set, which the next
	 * host of the kind starts with, may differ there from the record of what runs and from the installed discovery's
	 * choice, until a later rollout delivers them or a debt of theirs is paid. Apply's, Check again's and a change's.
	 */
	readonly #undelivered = new Set<PluginPath>();
	/** The apply path and the applied record, once the plugins loaded (`bind`): no turn starts before it. */
	readonly #bound = Promise.withResolvers<Loaded>();
	/** Settled when the last change queued so far settled: the next one's turn. */
	#tail: Promise<unknown>;

	/**
	 * Made before the plugins load, working in `own`. A change queued meanwhile (the start queues the plugin sources'
	 * startup commit first) waits for `bind`, then all take their turns in the order queued.
	 */
	constructor(own: Context) {
		this.#own = own;
		this.#tail = this.#bound.promise;
	}

	/** The plugins loaded: changes take their turns from now, rolled out through `loaded.applying`. */
	bind(loaded: Loaded): void {
		this.#loaded = loaded;
		this.#project(loaded);
		this.#bound.resolve(loaded);
	}

	/**
	 * A discovery was installed (its rows are the listed plugins now): the projection anew, and the last `pi.json`
	 * generation taken reported again against the plugins listed now (a name waiting for its plugin found it; no
	 * rollout: the discovery already chose by the file).
	 */
	discovered(): void {
		const loaded = this.#loaded;
		if (loaded === undefined) return;
		this.#file?.report(this.#project(loaded));
	}

	/** Runs `change` at its turn (`ServerRuntime.plugins.change`): a source change is never refused. */
	change(change: PublishChange, context: Context): Promise<SettledAnswer>;
	change(change: PluginChange, context: Context): Promise<ChangeAnswer>;
	change(change: PluginChange, context: Context): Promise<ChangeAnswer> {
		return awaitWithContext(
			this.#turn(
				(loaded) =>
					change.kind === "switch" ? this.#switch(change.request, loaded) : this.#source(change, loaded),
				context,
			),
			context,
		);
	}

	/**
	 * Applies every pending edit at its turn (`ServerRuntime.apply`) for `context` (its abort counts until the
	 * rollout's first step; after it, it ends only this wait), and pays what its rollout delivered.
	 */
	apply(context: Context): Promise<ApplyResult> {
		return awaitWithContext(
			this.#turn(async (loaded) => {
				const before = loaded.rows();
				const applied = await loaded.applying.apply(context);
				this.#delivered(applied);
				this.#pay(applied, loaded, ALL_OWED);
				// The evidence is the base's: plugin code gets the result alone.
				const { evidence: _evidence, ...result } = applied;
				return { ...result, manifests: changedManifests(before, loaded.rows()) };
			}, context),
			context,
		);
	}

	/**
	 * Takes the newest `pi.json` generation at its turn (`take`; the base's follower queues one per state it sees),
	 * reports its on and off entries and rolls out what they changed. `context` bounds only the wait for the turn.
	 */
	config(take: () => FileTurn | undefined, context: Context): Promise<void> {
		return awaitWithContext(
			this.#turn((loaded) => this.#config(take, loaded), context),
			context,
		);
	}

	/**
	 * Checks plugin folder `key` again at its turn (`ServerRuntime.plugins.recheck`, `recheck.ts`): a targeted apply of
	 * it, and pays what its rollout delivered of what is owed.
	 */
	recheck(key: PluginRowKey, context: Context): Promise<RecheckAnswer> {
		return awaitWithContext(
			this.#turn(async (loaded) => {
				const { answer, rollout, name } = await recheck(key, loaded, this.#own);
				if (rollout !== undefined) {
					this.#delivered(rollout);
					// Only what it took: the rechecked plugin's own debt, never another's or a repository's.
					this.#pay(rollout, loaded, { kind: "plugins", names: name === undefined ? [] : [name] });
				}
				return answer;
			}, context),
			context,
		);
	}

	/**
	 * `work`'s result at its turn: once every change queued before it settled. `context` or the server's own context
	 * aborted before the turn: `work` never runs. The next turn waits for `work` to settle, whoever still waits for it.
	 */
	#turn<T>(work: (loaded: Loaded) => Promise<T>, context: Context): Promise<T> {
		const previous = this.#tail;
		const result = (async () => {
			await awaitWithContext(previous, this.#own);
			const loaded = await this.#bound.promise;
			// Checked after the last wait, with none before `work`: the server may close between a wait's end and its
			// continuation.
			this.#own.abortSignal?.throwIfAborted();
			context.abortSignal?.throwIfAborted();
			this.changing.set(true);
			try {
				return await work(loaded);
			} finally {
				this.changing.set(false);
			}
		})();
		// The next turn waits for this one to settle, rejected or not, and keeps nothing of its outcome.
		this.#tail = result.then(
			() => {},
			() => {},
		);
		return result;
	}

	/**
	 * A source change at its turn: its publication, the repositories it published owed, then a rollout of everything
	 * owed (none when nothing is), answered with what it delivered.
	 */
	async #source(change: PublishChange, loaded: Loaded): Promise<SettledAnswer> {
		const { published, outcomes, switched = [] } = await change.publish(this.#own);
		// Committed with the publication: taken before its rollout discovers what it published.
		if (switched.length > 0) loaded.selection.switched(switched);
		const sources = new Map(change.sources.map(({ repository, source }) => [repository, source]));
		this.#owe(
			published.map((repository) => ({
				repository,
				// `publish` answers a subset of the change's repositories (its contract).
				source: sources.get(repository) as PluginSourceKey,
			})),
		);
		return this.#settle({ switched: [], sources: outcomes }, "source", loaded);
	}

	/**
	 * A switch at its turn (the file's head): refused, nothing written; or written, what it owes rolled out with
	 * everything else owed, answered with what it delivered.
	 */
	async #switch(request: SwitchRequest, loaded: Loaded): Promise<ChangeAnswer> {
		const rows = loaded.rows();
		const named = [...new Set(request.plugins)];
		const listed = chosenPlugins(rows.all);
		const inputs = { ...loaded.selection.inputs, required: requiredOfRows(rows.all) };
		// A name only folders the rows can't settle claim (two of them, a moved one) is an identity refusal alone, never
		// also an unknown name: the proposal checks the rest.
		const identity = identityRefusals(named, rows);
		const unsettled = new Set<string>(identity.map(({ plugin }) => plugin));
		const rest = request.plugins.filter((name) => !unsettled.has(name));
		const refusals = [
			...(rest.length === 0 ? [] : proposalFor({ ...request, plugins: rest }, listed, inputs)),
			...identity,
		];
		if (refusals.length > 0) return { kind: "refused", refusals };
		// Checked above: each named plugin is listed by its name.
		const switched = named.map((plugin) => ({ plugin: plugin as PluginName, on: request.on }));
		await loaded.write(switched, this.#own);
		loaded.selection.switched(switched);
		// Committed: shown at once, whatever its rollout delivers.
		const wanted = this.#project(loaded);
		this.#oweNamed(
			switched.map(({ plugin }) => plugin),
			wanted,
			loaded,
		);
		return this.#settle({ switched, sources: [] }, "switch", loaded);
	}

	/**
	 * A `pi.json` generation at its turn: the newest one then (`take`; one taken already is not taken again, and a
	 * superseded one is judged by the newer's report), its on and off lists taken as the selection's and projected, its
	 * entries reported, each listed plugin whose effective on or off they changed owed by what runs, then a rollout of
	 * everything owed when that changed anything.
	 */
	async #config(take: () => FileTurn | undefined, loaded: Loaded): Promise<void> {
		const turn = take();
		if (turn === undefined || turn.generation === this.#file?.generation) return;
		this.#file = turn;
		const rows = loaded.rows();
		const listed = chosenPlugins(rows.all);
		const required = requiredOfRows(rows.all);
		const before = selectionOf(listed, { ...loaded.selection.inputs, required });
		loaded.selection.filed(turn.file);
		const wanted = this.#project(loaded);
		turn.report(wanted);
		const changed = listed
			.map(({ name }) => name)
			.filter((name) => selected(before.get(name) ?? null) !== selected(wanted.get(name) ?? null));
		if (changed.length === 0) return;
		this.#oweNamed(changed, wanted, loaded);
		await this.#settle({ switched: [], sources: [] }, "config", loaded);
	}

	/** Publishes each listed plugin's switch from the selection's inputs now (`projection`), and answers them. */
	#project(loaded: Loaded): ReadonlyMap<PluginName, PluginSwitch> {
		const rows = loaded.rows().all;
		const switches = selectionOf(chosenPlugins(rows), { ...loaded.selection.inputs, required: requiredOfRows(rows) });
		this.projection.set([...switches].map(([plugin, current]) => ({ plugin, switch: current })));
		return switches;
	}

	/**
	 * Owes each of `named` its wanted state (`wanted`) when it differs from what runs or from what the installed discovery
	 * chose, when a rollout shipped it without delivering it everywhere, or when a debt of it is still outstanding: that
	 * one takes the latest direction and stays owed until a rollout converges, since a rollout that failed may have
	 * shipped what the record of what runs doesn't show (Chord's set, which the next worker starts with).
	 */
	#oweNamed(named: readonly PluginName[], wanted: ReadonlyMap<PluginName, PluginSwitch>, loaded: Loaded): void {
		const rows = loaded.rows();
		const owed = { ...this.owed.value.plugins };
		let changed = false;
		for (const plugin of named) {
			const on = selected(wanted.get(plugin) ?? null);
			const row = rows.byName(plugin);
			// The installed discovery's choice too: a kind's set may be made from it with no record of a host running it (a
			// first set under way, or one a failed rollout shipped to Chord but not to every host).
			const unsettled =
				row !== undefined &&
				(runs(row, loaded.applied.value, on) !== on ||
					selected(row.switch) !== on ||
					this.#undelivered.has(row.plugin));
			const next = on ? "on" : "off";
			if ((owed[plugin] === undefined && !unsettled) || owed[plugin] === next) continue;
			owed[plugin] = next;
			changed = true;
		}
		// Its followers see a new value only when a debt changed.
		if (changed) this.owed.set({ ...this.owed.value, plugins: owed });
	}

	/**
	 * Rolls out everything owed (nothing when nothing is), and only that (a targeted apply: the owed plugins' folders and
	 * the owed repositories' plugins, no other pending edit), recorded as a change of `kind`; answers with what it
	 * delivered: `delivered` once nothing is owed, else `owed` with the rollout's record and why.
	 */
	async #settle(answered: Answered, kind: "switch" | "config" | "source", loaded: Loaded): Promise<SettledAnswer> {
		const { plugins, repositories } = this.owed.value;
		const names = Object.keys(plugins) as PluginName[];
		if (repositories.length === 0 && names.length === 0) return { kind: "delivered", ...answered, record: null };
		const scope: ApplyScope =
			kind === "source"
				? { kind: "source", sources: repositories.map(({ source }) => source) }
				: { kind, plugins: names };
		// The folders the owed plugins hold now, after the write: a discovery finding them otherwise ships nothing.
		const identity = capture(
			names.map((name) => ({ kind: "name", name })),
			loaded.rows(),
		);
		if (identity.kind === "refused")
			return {
				kind: "owed",
				...answered,
				record: null,
				why: identityWords(targetWords(identity.target), identity.why),
			};
		let rollout: AppliedRollout;
		try {
			rollout = await loaded.applying.applyOnly(
				scope,
				this.#owedScope(loaded),
				withCaptured(identity.identity, this.#own),
			);
		} catch (error) {
			return {
				kind: "owed",
				...answered,
				record: null,
				why: error instanceof Error ? error.message : String(error),
			};
		}
		this.#delivered(rollout);
		const why = this.#pay(rollout, loaded, ALL_OWED);
		return why === undefined
			? { kind: "delivered", ...answered, record: rollout.record }
			: { kind: "owed", ...answered, record: rollout.record, why };
	}

	/**
	 * Which Chord names a targeted apply takes for what is owed: each owed plugin's folders (the one holding its name
	 * now, the other copies claiming it, and any a kind runs under it) and every plugin under an owed repository.
	 */
	#owedScope({ rows, applied }: Loaded): (name: string) => boolean {
		const lookup = rows();
		const taken = new Set<string>();
		for (const name of Object.keys(this.owed.value.plugins) as PluginName[]) {
			const scope = lookup.byName(name) === undefined ? undefined : lookup.scopeOf(name);
			if (scope?.kind === "scope") for (const { plugin } of [scope.winner, ...scope.claimants]) taken.add(plugin);
			for (const folders of Object.values(applied.value.kinds))
				for (const folder of folders) if (folder.name === name) taken.add(folder.plugin);
		}
		const repositories = this.owed.value.repositories.map(({ repository }) => repository);
		return (name) =>
			taken.has(name) || repositories.some((repository) => name === repository || name.startsWith(`${repository}/`));
	}

	/**
	 * Keeps which plugins `rollout` shipped without delivering everywhere (`#undelivered`): each one it built a script of
	 * or removed is undelivered while a kind's step didn't take it to every host, else delivered. A failed build shipped
	 * nothing; a plugin it didn't take stays as it was.
	 */
	#delivered({ evidence }: AppliedRollout): void {
		if (evidence === undefined) return;
		const { built, delivery, kinds } = evidence;
		const covered = [...kinds.values()].flat();
		const everywhere = new Map<PluginPath, boolean>();
		const take = (plugin: PluginPath, reached: boolean) =>
			everywhere.set(plugin, (everywhere.get(plugin) ?? true) && reached);
		// Chord names the plugins it built and removed: a plugin's Chord name enters Pi Roam here.
		for (const facet of built.facets)
			if (facet.kind === "script")
				take(facet.plugin as PluginPath, delivery.delivered(facet.plugin as PluginPath, facet.facet));
		for (const plugin of built.removed as readonly PluginPath[])
			take(
				plugin,
				covered.every((kind) => delivery.removed.get(kind)?.includes(plugin) === true),
			);
		for (const [plugin, reached] of everywhere)
			if (reached) this.#undelivered.delete(plugin);
			else this.#undelivered.add(plugin);
	}

	/** Owes `repositories` (one entry per repository: the latest source wins). */
	#owe(repositories: OwedState["repositories"]): void {
		if (repositories.length === 0) return;
		const added = new Set(repositories.map(({ repository }) => repository));
		const kept = this.owed.value.repositories.filter(({ repository }) => !added.has(repository));
		this.owed.set({ ...this.owed.value, repositories: [...kept, ...repositories] });
	}

	/**
	 * Pays what `rollout` delivered of what is owed and `paying` covers (the rest stays owed as it was), by the record of
	 * what each kind runs after it; why the first debt left is still owed, or `undefined` when none is.
	 */
	#pay(rollout: AppliedRollout, loaded: Loaded, paying: Paying): string | undefined {
		const applied = loaded.applied.value;
		const rows = loaded.rows();
		const reasons: string[] = [];
		const repositories = this.owed.value.repositories.filter(({ repository }) => {
			if (paying.kind === "plugins") return true;
			const why = undelivered(rollout, applied, repository);
			if (why !== undefined) reasons.push(why);
			return why !== undefined;
		});
		const plugins: Record<string, "on" | "off"> = {};
		for (const [name, owed] of Object.entries(this.owed.value.plugins)) {
			if (paying.kind === "plugins" && !paying.names.includes(name as PluginName)) {
				plugins[name] = owed;
				continue;
			}
			// The owed state's keys are the plugin names a switch wrote.
			const row = rows.byName(name as PluginName);
			const why = notSwitched(rollout, applied, row, name, owed);
			if (why === undefined) {
				// Switched as owed on every host: what the next host starts with agrees.
				if (row !== undefined) this.#undelivered.delete(row.plugin);
				continue;
			}
			plugins[name] = owed;
			reasons.push(why);
		}
		this.owed.set({ plugins, repositories });
		return reasons[0];
	}
}

/**
 * What a rollout may pay: everything owed (it took everything owed: a switch's, a source's, Apply's), or only the
 * debts of the plugins it took by name (Check again's: one folder proves nothing of another plugin or a repository).
 */
type Paying = { readonly kind: "all" } | { readonly kind: "plugins"; readonly names: readonly PluginName[] };

/** Everything owed: one value. */
const ALL_OWED: Paying = { kind: "all" };

/**
 * The named plugins a switch can't take by their names now: two folders claim one (no chosen row holds it then), its
 * folder moved, or only a shadowed copy holds it (the rows' scopes; a full Apply delivers those). A name no folder
 * claims and no kind runs is no plugin's: the check's `unknown`.
 */
function identityRefusals(
	named: readonly string[],
	rows: PluginRows,
): Extract<SwitchRefusal, { readonly kind: "identity" }>[] {
	return named.flatMap((name) => {
		if (pluginNameProblem(name) !== undefined) return [];
		// Checked above: a plugin name.
		const scope = rows.scopeOf(name as PluginName);
		if (scope.kind !== "refused" || (scope.plugins.length === 0 && rows.byName(name as PluginName) === undefined))
			return [];
		return [{ kind: "identity" as const, plugin: name as PluginName, words: identityWords(name, scope.why) }];
	});
}

/** What an identity refusal says. */
function identityWords(name: string, why: CaptureRefusal): string {
	switch (why) {
		// A folder target's alone: a switch captures names, whose scope always answers.
		case "gone":
			return `${name} is no longer listed: Apply delivers it`;
		case "ambiguous":
			return `two plugin folders are named ${name}: remove or rename one of them`;
		case "moved":
			return `${name} moved to another folder since it was applied: Apply delivers both`;
		case "shadowed":
			return `${name} is shadowed by the Pi's own copy: switch that one`;
	}
}

/**
 * Whether `row`'s plugin runs, as `applied` records it: off (`on` false) asks whether some kind still runs its folder;
 * on asks whether every kind of its facets runs it. A kind with no set yet runs nothing: nothing says its facet builds.
 */
function runs(row: PluginRow, applied: AppliedIdentity, on: boolean): boolean {
	if (!on) return Object.keys(applied.kinds).some((kind) => runsAt(row, applied, kind));
	return row.facets.every((kind) => runsAt(row, applied, kind));
}

/** Whether `applied` records `kind` running `row`'s folder. */
function runsAt(row: PluginRow, applied: AppliedIdentity, kind: string): boolean {
	return (
		applied.kinds[kind]?.some(
			({ plugin, root, dir }) => plugin === row.plugin && root === row.root && dir === row.dir,
		) === true
	);
}

/**
 * Why the switch of `name` (`row` its chosen row now, if any) owed `owed` isn't delivered after `rollout`, or
 * `undefined` when it is. The installed discovery chose it as owed (a kind's next set is made from it). Off: no kind
 * runs its folder, and a removal the rollout shipped reached every host of each
 * kind of its facets. On: for each kind of its facets, the facet the rollout built is a script that reached every host
 * of the kind (by the rollout's evidence, also for a kind's first set), or, not built by it, the kind runs its folder.
 */
function notSwitched(
	{ record, evidence }: AppliedRollout,
	applied: AppliedIdentity,
	row: PluginRow | undefined,
	name: string,
	owed: "on" | "off",
): string | undefined {
	if (record.stopped !== null) return `the rollout stopped at its ${record.stopped.step} step`;
	// The installed discovery chose it as owed: a kind's next set is made from that choice.
	if (row !== undefined && selected(row.switch) !== (owed === "on"))
		return `${name} is not ${owed} in the installed discovery yet`;
	if (owed === "off") {
		const kind = Object.entries(applied.kinds).find(([, folders]) => folders.some((folder) => folder.name === name));
		if (kind !== undefined) return `${name} is not removed from every ${kind[0]} host yet`;
		if (row === undefined || evidence === undefined || !evidence.built.removed.includes(row.plugin)) return undefined;
		const covered = new Set([...evidence.kinds.values()].flat());
		const left = row.facets.find(
			(each) => covered.has(each) && evidence.delivery.removed.get(each)?.includes(row.plugin) !== true,
		);
		return left === undefined ? undefined : `${name} is not removed from every ${left} host yet`;
	}
	if (row === undefined) return `${name} is not listed`;
	for (const kind of row.facets) {
		const built = evidence?.built.facets.find((facet) => facet.plugin === row.plugin && facet.facet === kind);
		if (evidence === undefined || built === undefined) {
			if (!runsAt(row, applied, kind)) return `${name} is not running on every ${kind} host yet`;
		} else if (built.kind === "failed") return `${name}'s ${kind} facet failed to build`;
		else if (!evidence.delivery.delivered(row.plugin, kind))
			return notReached(record, evidence.kinds, row.plugin, kind);
	}
	return undefined;
}

/**
 * Why `rollout` didn't deliver `repository`'s plugins (the file's head), or `undefined` when it did: it stopped at a
 * step, one of their facets it built failed to build or didn't reach every host of its kind, or a kind still runs
 * (`applied`, after the rollout) one of theirs it removed or rebuilt without that kind. A rollout that received no
 * build changed nothing of them.
 */
function undelivered(
	{ record, evidence }: AppliedRollout,
	applied: AppliedIdentity,
	repository: string,
): string | undefined {
	if (record.stopped !== null) return `the rollout stopped at its ${record.stopped.step} step`;
	if (evidence === undefined) return undefined;
	const { delivery, built, kinds } = evidence;
	const under = (plugin: string) => plugin === repository || plugin.startsWith(`${repository}/`);
	for (const facet of built.facets) {
		if (!under(facet.plugin)) continue;
		// Chord names the plugins it built: a plugin's Chord name enters Pi Roam here.
		const plugin = facet.plugin as PluginPath;
		if (facet.kind === "failed") return `${plugin}'s ${facet.facet} facet failed to build`;
		if (!delivery.delivered(plugin, facet.facet)) return notReached(record, kinds, plugin, facet.facet);
	}
	const removed = new Set(built.removed);
	for (const [kind, folders] of Object.entries(applied.kinds)) {
		for (const { plugin } of folders) {
			if (!under(plugin)) continue;
			// Removed, or shipped declaring no facet of this kind (Chord's rule for a kind's removal): its old one still
			// runs where the kind's step failed.
			const shipped = Object.hasOwn(built.plugins, plugin) ? built.plugins[plugin] : undefined;
			const gone = removed.has(plugin) || (shipped !== undefined && shipped.facets[kind] === undefined);
			if (gone) return `${plugin} is not removed from every ${kind} host yet`;
		}
	}
	return undefined;
}

/** Why `plugin`'s facet of `kind` didn't reach every host of its kind, as `record` tells it. */
function notReached(record: ApplyRecord, kinds: RolloutEvidence["kinds"], plugin: PluginPath, kind: string): string {
	const step = record.steps.find(({ name }) => kinds.get(name)?.includes(kind));
	for (const host of step?.hosts ?? []) {
		if (host.kind === "failed") return `${host.host} failed`;
		if (host.kind === "reloaded" && host.failed.some((failed) => failed.plugin === plugin))
			return `${plugin} failed on ${host.host}`;
	}
	return `${plugin}'s ${kind} facet didn't reach every host`;
}
