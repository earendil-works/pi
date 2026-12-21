// What `ControlPlugins` shows as `failures`: one entry per host that runs, holding what it last reported. Hosts are
// told apart by a tagged identity, so a session named `server` is a session. Every report of the server and the
// workers is the host's complete list against the set it was told to run, so the latest replaces the entry; the page's
// entry has a second source (below).
//
// Reports of two workers of a session may arrive in any order (a wrap's channels): each carries its worker's number
// (the server's clock at its start), the entry keeps the highest seen and drops a lower one, and the exit of the
// current number removes the entry and the number. A dead worker's late `ready` after its successor also exited shows
// again, but its own late `exited` follows it (one worker's reports keep their order) and removes it: nothing stays
// behind.
//
// The page's entry has two sources: the plugins whose web facet failed to build (the first set's, then each apply's web
// step's complete list), and those the owner's pages report failing to load (`pi.page-plugins`), a page's script that
// threw where it ran. A load failure is kept per plugin, the latest lines winning, until an apply's web step publishes
// another script of that plugin (added, changed or removed): the pages then load the new one and report it again if it
// fails too. Only a plugin the pages are served is kept: the first set's built plugins, then each step's added ones,
// less its removed ones (a report arriving before the first set is checked against it then); a plugin whose rebuild
// failed keeps its last script, served, and its load failure. While its build fails a plugin shows its build's failure
// alone; the load failure is kept (and logged) and shows again once a build of the same script stands. Two limits,
// both from Chord's page reporting only failures and naming no script digest: a page still loading the old script when
// an apply published a new one reports its old failure after the step cleared it, and it shows until an apply changes
// that plugin again; and a restart of the server forgets the load failures until a page loads the scripts again, which
// an open page does when it reconnects to the restarted server (Chord applies again a set it doesn't wholly run).
//
// The list is published only when it changed. The last apply's record is history and is never read here.

import type { FailedPlugin, HostFailures, LoadReport, ReloadReport, RunningHost } from "@earendil-works/pi-roam/v1";
import type { WorkerIncarnation, WorkerPluginsReport } from "@earendil-works/pi-roam/v1/server";
import type { SessionId } from "./api/v1/shared/ids.ts";
import { failedPlugins } from "./failure-lines.ts";
import { FollowedValue } from "./followed-value.ts";

/** A session's entry: the number of the worker that made it (the highest seen), and what it reported. */
type SessionEntry = { readonly incarnation: WorkerIncarnation; readonly shown: HostFailures };

/** A base host: the server or its page. */
export type BaseHost = "server" | "web";

/** Told each base host's start failures once: the server's load, the page's first set of builds. */
export type StartFailureReport = (host: BaseHost, failed: FailedPlugin) => void;

/** The base hosts' identities, as `failures` shows them. */
const BASE: Readonly<Record<BaseHost, RunningHost>> = { server: { kind: "server" }, web: { kind: "web" } };

/** Each running host's current failures. */
export class PluginFailures {
	readonly #report: StartFailureReport;
	readonly #base = new Map<BaseHost, HostFailures>();
	/** The sessions' workers by session id, in the order they started. */
	readonly #sessions = new Map<string, SessionEntry>();
	/**
	 * What `ControlPlugins` follows: the entries as one list (the server, the page, then each worker).
	 */
	readonly followed = new FollowedValue<HostFailures[]>([]);

	/**
	 * The page's set: its build failures and the web plugins the pages are served (see the file's head); `undefined`
	 * until its first set of web scripts.
	 */
	#web: { builds: readonly FailedPlugin[]; readonly served: Set<string> } | undefined;
	/** The plugins the owner's pages reported failing to load, by plugin, in the order first reported. */
	readonly #webLoads = new Map<string, FailedPlugin>();

	/** `report`: told each base host's start failures once (the server's log); none by default. */
	constructor(report: StartFailureReport = () => {}) {
		this.#report = report;
	}

	/** The server's load report: the plugins it left out, each told once. */
	serverStarted(report: LoadReport): void {
		const failed = failedPlugins(report.failed);
		for (const each of failed) this.#report("server", each);
		this.serverReported(failed);
	}

	/**
	 * The plugins failing now on the server and in the page (its builds, and its loads the owner's pages reported), each
	 * once, server first: what the status's `failing` names.
	 */
	failingNow(): readonly string[] {
		const failing = new Set<string>();
		for (const host of ["server", "web"] as const)
			for (const { plugin } of this.#base.get(host)?.failed ?? []) failing.add(plugin);
		return [...failing];
	}

	/** The server's complete list of failing plugins (its own array): its entry from now on, if it changed. */
	serverReported(failed: FailedPlugin[]): void {
		this.#baseReported("server", failed);
	}

	/**
	 * The page's first set of web scripts: `served`, the plugins it built and the pages run, and `failed`, those whose
	 * web facet failed to build. A load failure reported before it of a plugin not served goes. Later sets are steps'.
	 */
	webStarted(served: readonly string[], failed: FailedPlugin[]): void {
		if (this.#web !== undefined) return;
		this.#web = { builds: failed, served: new Set(served) };
		for (const each of failed) this.#report("web", each);
		for (const plugin of this.#webLoads.keys()) if (!this.#web.served.has(plugin)) this.#webLoads.delete(plugin);
		this.#showWeb();
	}

	/**
	 * An apply's web step: `failed`, the set's complete list of failed builds; `published`, the plugins whose script it
	 * added, changed or removed (Chord's report), whose load failures it drops (see the file's head).
	 */
	webReported(failed: FailedPlugin[], published: ReloadReport["plugins"]): void {
		// Chord's web step awaits the surface's first build, whose `scripts("web")` calls `webStarted` through the base's
		// plugins component. A surface whose first publication is this step's (one built on Chord's own component, a
		// test's) serves exactly the plugins it added.
		this.#web ??= { builds: failed, served: new Set() };
		const web = this.#web;
		web.builds = failed;
		for (const plugin of published.added) web.served.add(plugin);
		for (const plugin of published.removed) web.served.delete(plugin);
		for (const plugin of [...published.added, ...published.changed, ...published.removed])
			this.#webLoads.delete(plugin);
		this.#showWeb();
	}

	/**
	 * An owner's page's report of plugins that failed to load there: each kept with its lines (see the file's head).
	 * Answers those new or with other lines than before, for the server's log; a plugin the pages aren't served goes.
	 */
	pageFailed(failed: readonly FailedPlugin[]): FailedPlugin[] {
		const news: FailedPlugin[] = [];
		for (const failure of failed) {
			if (this.#web !== undefined && !this.#web.served.has(failure.plugin)) continue;
			const kept = this.#webLoads.get(failure.plugin);
			if (kept !== undefined && sameLines(kept.lines, failure.lines)) continue;
			this.#webLoads.set(failure.plugin, failure);
			news.push(failure);
		}
		if (news.length > 0) this.#showWeb();
		return news;
	}

	/**
	 * The load failures the owner's pages reported and no apply cleared since, but of the plugins whose build fails now:
	 * an apply's record adds them.
	 */
	webLoads(): FailedPlugin[] {
		const builds = new Set((this.#web?.builds ?? []).map(({ plugin }) => plugin));
		return [...this.#webLoads.values()].filter(({ plugin }) => !builds.has(plugin));
	}

	/** The page's entry: its build failures, then the load failures of the plugins that built. */
	#showWeb(): void {
		this.#baseReported("web", [...(this.#web?.builds ?? []), ...this.webLoads()]);
	}

	/** Base host `host`'s complete list of failing plugins (its own array): its entry from now on, if it changed. */
	#baseReported(host: BaseHost, failed: FailedPlugin[]): void {
		const entry = this.#base.get(host);
		if (entry !== undefined && sameFailures(entry.failed, failed)) return;
		this.#base.set(host, { host: BASE[host], failed });
		this.#publish();
	}

	/** A runner's report of session `session`'s worker. */
	worker(session: SessionId, report: WorkerPluginsReport): void {
		const entry = this.#sessions.get(session);
		switch (report.kind) {
			case "ready": {
				// Older than the current worker: a late `ready` of one replaced.
				if (entry !== undefined && report.incarnation < entry.incarnation) return;
				const failed = failedPlugins(report.report.failed);
				// The next worker of a session whose entry is still shown (its predecessor's exit not yet arrived), with
				// the same list, and that entry last already: only the kept number rises, so the predecessor's exit is
				// dropped. The published list is the entries now, so its last item tells the entry's place.
				if (
					entry !== undefined &&
					sameFailures(entry.shown.failed, failed) &&
					this.followed.value.at(-1) === entry.shown
				) {
					this.#sessions.set(session, { incarnation: report.incarnation, shown: entry.shown });
					return;
				}
				// A new worker of the session: its entry is its own (it goes last).
				this.#sessions.delete(session);
				this.#sessions.set(session, {
					incarnation: report.incarnation,
					shown: { host: { kind: "session", session }, failed },
				});
				break;
			}
			case "reloaded":
			case "runs": {
				if (entry?.incarnation !== report.incarnation) return;
				const failed = report.kind === "runs" ? [] : failedPlugins(report.report.failed);
				// The same list as before: the entry stays the same object, and nothing is published.
				if (sameFailures(entry.shown.failed, failed)) return;
				this.#sessions.set(session, { incarnation: entry.incarnation, shown: { host: entry.shown.host, failed } });
				break;
			}
			case "exited":
				if (entry?.incarnation !== report.incarnation) return;
				this.#sessions.delete(session);
				break;
		}
		this.#publish();
	}

	/** Publishes the entries: unchanged ones as the same objects. */
	#publish(): void {
		const shown: HostFailures[] = [];
		for (const host of ["server", "web"] as const) {
			const entry = this.#base.get(host);
			if (entry !== undefined) shown.push(entry);
		}
		for (const { shown: entry } of this.#sessions.values()) shown.push(entry);
		this.followed.set(shown);
	}
}

/** Whether two lists of failures are the same, field by field: each plugin with the same lines, in the same order. */
function sameFailures(a: readonly FailedPlugin[], b: readonly FailedPlugin[]): boolean {
	return (
		a.length === b.length &&
		a.every((failure, i) => failure.plugin === b[i]!.plugin && sameLines(failure.lines, b[i]!.lines))
	);
}

/** Whether two failures' lines are the same, line by line. */
function sameLines(a: readonly string[], b: readonly string[]): boolean {
	return a.length === b.length && a.every((line, i) => line === b[i]);
}
