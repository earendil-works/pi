// The one ordering point for what runs (target §21, "On and off"): a plugin source's publication and Apply, one at a
// time, each to settlement once its turn came, in the server's own context; the caller's context bounds only its wait.
// It keeps what committed changes owe, apart from the plugins' pending edits (in memory: a restart pays everything, as
// the start loads what is listed), paid only by a rollout that delivered it.
//
// Until Chord's targeted apply (`applyOnly`) lands, a change's rollout is the one full apply (`Applying.apply`): it
// also ships every other pending edit. A published repository is paid by a rollout that stopped at no step and
// delivered every plugin under it (its Chord names `<repository>` and `<repository>/…`): each facet of theirs it built
// is a script that reached every host of its kind (the rollout's evidence, `deliveryOf`; a failed build is never paid,
// also where no host of its kind runs), and no kind still runs one of theirs it removed or rebuilt without that kind
// (the applied record after the rollout: a kind keeps an old facet where its step failed). Nothing may rely on a
// source change shipping only its own repository.

import { awaitWithContext, type Context } from "@earendil-works/chord/context";
import type { ApplyRecord, ChangeAnswer, PluginPath, PluginSourceKey } from "@earendil-works/p4/v1";
import type { ApplyResult, OwedState, PluginChange } from "@earendil-works/p4/v1/server";
import type { AppliedIdentity, AppliedPlugins } from "./applied-plugins.ts";
import type { AppliedRollout, Applying, RolloutEvidence } from "./applying.ts";
import { FollowedValue } from "./followed-value.ts";

/** What the queue works with once the plugins loaded: the apply path, and the record of what each kind runs. */
export type Loaded = { readonly applying: Pick<Applying, "apply">; readonly applied: Pick<AppliedPlugins, "value"> };

/** The base's changes of what runs, one at a time. */
export class PluginChanges {
	/** The server's own context: a change runs in it from its turn on, and its close ends what waits. */
	readonly #own: Context;
	/** What committed changes still owe, followed (`ServerRuntime.plugins.owed`). */
	readonly owed = new FollowedValue<OwedState>({ plugins: {}, repositories: [] });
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
		this.#bound.resolve(loaded);
	}

	/** Runs `change` at its turn (`ServerRuntime.plugins.change`). */
	change(change: PluginChange, context: Context): Promise<ChangeAnswer> {
		return awaitWithContext(
			this.#turn((loaded) => this.#source(change, loaded), context),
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
				const applied = await loaded.applying.apply(context);
				this.#pay(applied, loaded.applied.value);
				// The evidence is the base's: plugin code gets the result alone.
				const { evidence: _evidence, ...result } = applied;
				return result;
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
			return work(loaded);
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
	async #source(change: PluginChange, { applying, applied }: Loaded): Promise<ChangeAnswer> {
		const { published, outcomes } = await change.publish(this.#own);
		const sources = new Map(change.sources.map(({ repository, source }) => [repository, source]));
		this.#owe(
			published.map((repository) => ({
				repository,
				// `publish` answers a subset of the change's repositories (its contract).
				source: sources.get(repository) as PluginSourceKey,
			})),
		);
		const answered = { switched: [], sources: outcomes };
		if (this.owed.value.repositories.length === 0) return { kind: "delivered", ...answered, record: null };
		let rollout: AppliedRollout;
		try {
			rollout = await applying.apply(this.#own);
		} catch (error) {
			return {
				kind: "owed",
				...answered,
				record: null,
				why: error instanceof Error ? error.message : String(error),
			};
		}
		this.#pay(rollout, applied.value);
		// What is still owed is what this rollout didn't deliver: the first such repository says why.
		const left = this.owed.value.repositories[0];
		const why = left === undefined ? undefined : undelivered(rollout, applied.value, left.repository);
		return why === undefined
			? { kind: "delivered", ...answered, record: rollout.record }
			: { kind: "owed", ...answered, record: rollout.record, why };
	}

	/** Owes `repositories` (one entry per repository: the latest source wins). */
	#owe(repositories: OwedState["repositories"]): void {
		if (repositories.length === 0) return;
		const added = new Set(repositories.map(({ repository }) => repository));
		const kept = this.owed.value.repositories.filter(({ repository }) => !added.has(repository));
		this.owed.set({ ...this.owed.value, repositories: [...kept, ...repositories] });
	}

	/** Pays each owed repository `rollout` delivered, `applied` the record of what each kind runs after it. */
	#pay(rollout: AppliedRollout, applied: AppliedIdentity): void {
		const { repositories } = this.owed.value;
		const left = repositories.filter(({ repository }) => undelivered(rollout, applied, repository) !== undefined);
		if (left.length !== repositories.length) this.owed.set({ ...this.owed.value, repositories: left });
	}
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
		// Chord names the plugins it built: a plugin's Chord name enters p4 here.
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
