// What `control.plugins` shows as `failures`: one entry per host that runs (the base's server, its page, each session's
// worker, told apart by a tagged identity, so a session named `server` is a session), with the plugins failing there
// now (empty when none), from every live report of that host. Each entry is one incarnation of its host: a start's
// report makes a new one (the server's load, the page's first set of web scripts, a worker's `ready`); a reload's report
// on that host takes out every plugin it reloaded (added, changed, removed) and puts in those whose new code failed (a
// build or setup that fails again in an unrelated apply stays failing); after an apply, a plugin it shipped that Chord
// no longer marks dirty leaves the entries of the incarnations that ran when the rollout began, which its steps
// accounted for, also where nothing was reloaded because the host already runs those bytes (a repair back to old
// bytes), never one that started since (it reports its own start); a worker's exit removes its entry. So a plugin
// repaired by an apply shows loaded without a restart, a fresh server or a session's next worker shows only its own
// start, and the last apply's record is never read here. Server and web entries change in the base's own calls; a
// worker's through the runner's reports (`ServerRuntime.workerReported`).

import type { FailedPlugin, HostFailures, LoadReport, ReloadReport, RunningHost } from "@earendil-works/p4/v1";
import type { WorkerPluginsReport } from "@earendil-works/p4/v1/server";
import { failedPlugins } from "./failure-lines.ts";
import { FollowedValue } from "./followed-value.ts";

/** A base host: the server or its page. */
export type BaseHost = "server" | "web";

/** One incarnation of a running host and what fails there now. */
type Entry = { readonly incarnation: number; readonly shown: HostFailures };

/** The base hosts' identities, as `failures` shows them. */
const BASE: Readonly<Record<BaseHost, RunningHost>> = { server: { kind: "server" }, web: { kind: "web" } };

/** Each running host's current failures. */
export class PluginFailures {
	readonly #base = new Map<BaseHost, Entry>();
	/** The sessions' workers by session id, in the order they started. */
	readonly #sessions = new Map<string, Entry>();
	/** The last incarnation given: each start takes the next. */
	#incarnations = 0;
	/** What `control.plugins` follows: the entries as one list (the server, the page, then each worker). */
	readonly followed = new FollowedValue<HostFailures[]>([]);

	/** The server's load report: the plugins it left out. */
	serverStarted(report: LoadReport): void {
		this.#base.set("server", this.#started(BASE.server, failedPlugins(report.failed)));
		this.#publish();
	}

	/** The page's first set of web scripts: the plugins whose web facet failed to build. Later sets are rollouts'. */
	webStarted(failed: FailedPlugin[]): void {
		if (this.#base.has("web")) return;
		this.#base.set("web", this.#started(BASE.web, failed));
		this.#publish();
	}

	/** A reload's report on base host `host` (its rollout step's). */
	baseReloaded(host: BaseHost, report: ReloadReport): void {
		if (reloadedIn(this.#base, host, report)) this.#publish();
	}

	/** A runner's report of session `session`'s worker. */
	worker(session: string, report: WorkerPluginsReport): void {
		switch (report.kind) {
			case "ready":
				// A new worker of the session: a new incarnation, its entry its own (it goes last).
				this.#sessions.delete(session);
				this.#sessions.set(
					session,
					this.#started({ kind: "session", session }, failedPlugins(report.report.failed)),
				);
				this.#publish();
				return;
			case "reloaded":
				if (reloadedIn(this.#sessions, session, report.report)) this.#publish();
				return;
			case "exited":
				if (this.#sessions.delete(session)) this.#publish();
				return;
		}
	}

	/** The newest incarnation now: what an apply's rollout begins with (`cleared` reaches up to it). */
	incarnation(): number {
		return this.#incarnations;
	}

	/**
	 * Takes `plugins` (an apply set them up on every host of every step) out of the entries of incarnations up to
	 * `upTo` (those that ran when its rollout began); a host started since keeps what it reported.
	 */
	cleared(plugins: readonly string[], upTo: number): void {
		if (plugins.length === 0) return;
		const clean = new Set(plugins);
		// Both: neither may be skipped when the other changed.
		const inBase = clearedIn(this.#base, clean, upTo);
		const inSessions = clearedIn(this.#sessions, clean, upTo);
		if (inBase || inSessions) this.#publish();
	}

	/** A new incarnation of `host` with `failed` (its own array). */
	#started(host: RunningHost, failed: FailedPlugin[]): Entry {
		this.#incarnations += 1;
		return { incarnation: this.#incarnations, shown: { host, failed } };
	}

	/** Publishes the entries: unchanged ones as the same objects. */
	#publish(): void {
		const shown: HostFailures[] = [];
		for (const host of ["server", "web"] as const) {
			const entry = this.#base.get(host);
			if (entry !== undefined) shown.push(entry.shown);
		}
		for (const entry of this.#sessions.values()) shown.push(entry.shown);
		this.followed.set(shown);
	}
}

/**
 * Takes `clean` out of the entries in `entries` of incarnations up to `upTo`, in place; whether one changed.
 */
function clearedIn<K>(entries: Map<K, Entry>, clean: ReadonlySet<string>, upTo: number): boolean {
	let changed = false;
	for (const [key, entry] of entries) {
		if (entry.incarnation > upTo) continue;
		const left = entry.shown.failed.filter(({ plugin }) => !clean.has(plugin));
		if (left.length === entry.shown.failed.length) continue;
		entries.set(key, { incarnation: entry.incarnation, shown: { host: entry.shown.host, failed: left } });
		changed = true;
	}
	return changed;
}

/**
 * Applies a reload's `report` to the entry of `key` in `entries`, if it has one: the plugins it reloaded out, those that
 * failed again in; whether the entry changed.
 */
function reloadedIn<K>(entries: Map<K, Entry>, key: K, report: ReloadReport): boolean {
	const entry = entries.get(key);
	if (entry === undefined) return false;
	const { added, changed, removed } = report.plugins;
	const again = failedPlugins(report.failed);
	const reloaded = new Set([...added, ...changed, ...removed, ...again.map(({ plugin }) => plugin)]);
	const left = entry.shown.failed.filter(({ plugin }) => !reloaded.has(plugin));
	if (left.length === entry.shown.failed.length && again.length === 0) return false;
	entries.set(key, { incarnation: entry.incarnation, shown: { host: entry.shown.host, failed: [...left, ...again] } });
	return true;
}
