// What `@earendil-works/p4-control.plugins` shows as `failures`: one entry per host that runs (the base's server, its
// page, each session's worker, told apart by a tagged identity, so a session named `server` is a session), holding
// exactly what that host last reported. Every report a host makes is its complete list of the plugins failing there
// against the set it was told to run: a start's (the server's load, the page's first set of web scripts, a worker's
// `ready`), each step's of an apply (the server's reload, the page's publication, a worker's reload, or a worker's skip
// when it already runs the set, which reports nothing failing), so the latest report replaces the entry and nothing
// else edits it. A plugin no longer in the set is in no later report; a host started after a step keeps its own start's
// report. A worker's exit removes its entry. Each worker report carries the number of the worker that made it (the
// server's clock at its start: a session's next worker has a higher one), and reports of two workers of a session may
// arrive in any order (a wrap's channels): the entry keeps the highest number seen, a report of a lower one (a late
// report of a worker that crashed or was replaced, its `ready` included) is dropped, and the exit of the current number
// removes the entry and the number with it. A dead worker's late `ready` after its successor also exited is shown
// again, but its own late `exited` follows it (one worker's reports keep their order) and removes it: nothing stays
// behind. The list is published only when it changed: a host came or went, an entry moved, or its list changed
// (compared plugin by plugin, line by line); a session's next worker with its predecessor's list, its entry last
// already, only raises the number kept beside it. The last apply's record is history and is never read here. The base's
// entries change in the base's own calls; a worker's through the runner's reports (`ServerRuntime.workerReported`).

import type { FailedPlugin, HostFailures, LoadReport, RunningHost } from "@earendil-works/p4/v1";
import type { WorkerIncarnation, WorkerPluginsReport } from "@earendil-works/p4/v1/server";
import type { SessionId } from "./api/v1/ids.ts";
import { failedPlugins } from "./failure-lines.ts";
import { FollowedValue } from "./followed-value.ts";

/** A base host: the server or its page. */
export type BaseHost = "server" | "web";

/** A session's entry: the number of the worker that made it (the highest seen), and what it reported. */
type SessionEntry = { readonly incarnation: WorkerIncarnation; readonly shown: HostFailures };

/** The base hosts' identities, as `failures` shows them. */
const BASE: Readonly<Record<BaseHost, RunningHost>> = { server: { kind: "server" }, web: { kind: "web" } };

/** Each running host's current failures. */
export class PluginFailures {
	readonly #base = new Map<BaseHost, HostFailures>();
	/** The sessions' workers by session id, in the order they started. */
	readonly #sessions = new Map<string, SessionEntry>();
	/**
	 * What `@earendil-works/p4-control.plugins` follows: the entries as one list (the server, the page, then each
	 * worker).
	 */
	readonly followed = new FollowedValue<HostFailures[]>([]);

	/** The server's load report: the plugins it left out. */
	serverStarted(report: LoadReport): void {
		this.baseReported("server", failedPlugins(report.failed));
	}

	/** The page's first set of web scripts: the plugins whose web facet failed to build. Later sets are its steps'. */
	webStarted(failed: FailedPlugin[]): void {
		if (this.#base.has("web")) return;
		this.baseReported("web", failed);
	}

	/** Base host `host`'s complete list of failing plugins (its own array): its entry from now on, if it changed. */
	baseReported(host: BaseHost, failed: FailedPlugin[]): void {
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
		a.every(
			(failure, i) =>
				failure.plugin === b[i]!.plugin &&
				failure.lines.length === b[i]!.lines.length &&
				failure.lines.every((line, j) => line === b[i]!.lines[j]),
		)
	);
}
