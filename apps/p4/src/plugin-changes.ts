// The one ordering point for what runs (target §21, "On and off"): a plugin source's publication and Apply, one at a
// time, each to settlement once its turn came, in the server's own context; the caller's context bounds only its wait.
// It keeps what committed changes owe, apart from the plugins' pending edits, paid only by a rollout that delivered it.
//
// Until Chord's targeted apply (`applyOnly`) lands, a change's rollout is the one full apply (`Applying.start`): it also
// ships every other pending edit. A published repository is paid by a rollout that stopped at no step, failed no host,
// and failed none of the repository's plugins on any host, as its record says. Nothing may rely on a source change
// shipping only its own repository.

import { awaitWithContext, type Context } from "@earendil-works/chord/context";
import type { ApplyRecord, ChangeAnswer, PluginSourceKey } from "@earendil-works/p4/v1";
import type { ApplyResult, OwedState, PluginChange } from "@earendil-works/p4/v1/server";
import type { Applying } from "./applying.ts";
import { FollowedValue } from "./followed-value.ts";

/** The base's changes of what runs, one at a time. */
export class PluginChanges {
	/** The server's own context: a change runs in it from its turn on, and its close ends what waits. */
	readonly #own: Context;
	/** What committed changes still owe, followed (`ServerRuntime.plugins.owed`). */
	readonly owed = new FollowedValue<OwedState>({ plugins: {}, repositories: [] });
	/** The apply path, once the plugins loaded (`bind`). */
	#applying: Pick<Applying, "start"> | undefined;
	/** Settled once the plugins loaded: no turn starts before it. */
	readonly #bound = Promise.withResolvers<void>();
	/** Settled when the last change queued so far settled: the next one's turn. */
	#tail: Promise<void>;

	/**
	 * Made before the plugins load, working in `own`. A change queued meanwhile (the start's own commit, queued first)
	 * waits for `bind`, then all take their turns in the order queued.
	 */
	constructor(own: Context) {
		this.#own = own;
		this.#tail = this.#bound.promise;
	}

	/** The plugins loaded: changes take their turns from now, rolled out through `applying`. */
	bind(applying: Pick<Applying, "start">): void {
		this.#applying = applying;
		this.#bound.resolve();
	}

	/** Runs `change` at its turn (`ServerRuntime.plugins.change`). */
	change(change: PluginChange, context: Context): Promise<ChangeAnswer> {
		return awaitWithContext(
			this.#turn(() => this.#source(change), context),
			context,
		);
	}

	/**
	 * Applies every pending edit at its turn (`ServerRuntime.apply`), as `Applying.apply` does for `context`, and pays
	 * what its rollout delivered.
	 */
	apply(context: Context): Promise<ApplyResult> {
		return awaitWithContext(
			this.#turn(async () => {
				const result = await this.#applyingNow().start(context);
				this.#pay(result.record);
				return result;
			}, context),
			context,
		);
	}

	/**
	 * `work`'s result at its turn: once every change queued before it settled. `context` aborted before the turn: `work`
	 * never runs. The next turn waits for `work` to settle, whoever still waits for it.
	 */
	#turn<T>(work: () => Promise<T>, context: Context): Promise<T> {
		const previous = this.#tail;
		const settled = Promise.withResolvers<void>();
		this.#tail = settled.promise;
		const result = (async () => {
			try {
				await awaitWithContext(previous, this.#own);
				context.abortSignal?.throwIfAborted();
				return await work();
			} finally {
				settled.resolve();
			}
		})();
		// A caller that stopped waiting leaves the result to nobody: its change ran to its end, or never ran.
		result.catch(() => {});
		return result;
	}

	/** The apply path; called only from a turn, which starts after `bind`. */
	#applyingNow(): Pick<Applying, "start"> {
		// A turn starts only once `bind` set it.
		return this.#applying!;
	}

	/**
	 * A source change at its turn: its publication, the repositories it published owed, then a rollout of everything
	 * owed (none when nothing is), answered with what it delivered.
	 */
	async #source(change: PluginChange): Promise<ChangeAnswer> {
		const { published, outcomes } = await change.publish(this.#own);
		const sources = new Map(change.sources.map(({ repository, source }) => [repository, source]));
		this.#owe(
			published.map((repository) => ({
				repository,
				// `publish` answers a subset of the change's repositories (its contract).
				source: sources.get(repository) as PluginSourceKey,
			})),
		);
		const answered = { switched: [], sources: [...outcomes] };
		if (this.owed.value.repositories.length === 0) return { kind: "delivered", ...answered, record: null };
		let result: ApplyResult;
		try {
			result = await this.#applyingNow().start(this.#own);
		} catch (error) {
			return {
				kind: "owed",
				...answered,
				record: null,
				why: error instanceof Error ? error.message : String(error),
			};
		}
		this.#pay(result.record);
		// What is still owed is what this rollout didn't deliver: the first such repository says why.
		const left = this.owed.value.repositories[0];
		const why = left === undefined ? undefined : undelivered(result.record, left.repository);
		return why === undefined
			? { kind: "delivered", ...answered, record: result.record }
			: { kind: "owed", ...answered, record: result.record, why };
	}

	/** Owes `repositories` (one entry per repository: the latest source wins). */
	#owe(repositories: OwedState["repositories"]): void {
		if (repositories.length === 0) return;
		const added = new Set(repositories.map(({ repository }) => repository));
		const kept = this.owed.value.repositories.filter(({ repository }) => !added.has(repository));
		this.owed.set({ ...this.owed.value, repositories: [...kept, ...repositories] });
	}

	/** Pays each owed repository `record`'s rollout delivered. */
	#pay(record: ApplyRecord): void {
		const { repositories } = this.owed.value;
		const left = repositories.filter(({ repository }) => undelivered(record, repository) !== undefined);
		if (left.length !== repositories.length) this.owed.set({ ...this.owed.value, repositories: left });
	}
}

/**
 * Why `record`'s rollout didn't deliver `repository`'s plugins (their Chord names `repository` or under
 * `repository/`), or `undefined` when it did: it stopped at a step, a host failed, or one of them failed on a host.
 */
function undelivered(record: ApplyRecord, repository: string): string | undefined {
	if (record.stopped !== null) return `the rollout stopped at its ${record.stopped.step} step`;
	for (const { hosts } of record.steps) {
		for (const host of hosts) {
			if (host.kind === "failed") return `${host.host} failed`;
			if (host.kind !== "reloaded") continue;
			const failed = host.failed.find(({ plugin }) => plugin === repository || plugin.startsWith(`${repository}/`));
			if (failed !== undefined) return `${failed.plugin} failed on ${host.host}`;
		}
	}
	return undefined;
}
