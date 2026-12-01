// What `control.plugins` shows as `failedAtStart`: one entry per host that runs, with the plugins failing there now that
// the last apply does not show (empty when none). One rule, per plugin, on every host: a start's report sets the
// host's entry (the server's load, the page's first set of web scripts, a worker's `ready`); a reload's report on that
// host takes out every plugin it reloaded (added, changed, removed, or failed again: its outcome is then the apply's
// record's); a worker's exit removes its entry. So a plugin that failed at the server's start and was repaired by an
// apply shows loaded without a restart, and a plugin that failed at a worker's start and was not reloaded since still
// shows failed there. Server and web entries change in the base's own calls; a worker's through the runner's reports
// (`ServerRuntime.workerReported`).

import type { FailedPlugin, HostFailures, LoadReport, ReloadReport } from "@earendil-works/p4/v1";
import type { WorkerPluginsReport } from "@earendil-works/p4/v1/server";
import { failedPlugins } from "./failure-lines.ts";
import { FollowedValue } from "./followed-value.ts";

/** The server's host, as its rollout step names it. */
export const SERVER_HOST = "server";

/** The page's host, as the web surface's rollout step names it. */
export const WEB_HOST = "web";

/** Each running host's current failures outside the last apply. */
export class PluginFailures {
	/** The entries, in the order their hosts started: the server, the page, then each worker. */
	readonly #hosts = new Map<string, HostFailures>();
	/** What `control.plugins` follows: the entries as one list, a new one at each change. */
	readonly followed = new FollowedValue<HostFailures[]>([]);

	/** The server's load report: the plugins it left out. */
	serverStarted(report: LoadReport): void {
		this.#set(SERVER_HOST, failedPlugins(report.failed));
	}

	/** The page's first set of web scripts: the plugins whose web facet failed to build. Later sets are rollouts'. */
	webStarted(failed: readonly FailedPlugin[]): void {
		if (this.#hosts.has(WEB_HOST)) return;
		this.#set(WEB_HOST, failed);
	}

	/** A reload's report on `host`: the plugins it reloaded leave the host's entry. */
	reloaded(host: string, report: ReloadReport): void {
		const entry = this.#hosts.get(host);
		if (entry === undefined) return;
		const { added, changed, removed } = report.plugins;
		const reloaded = new Set([...added, ...changed, ...removed, ...report.failed.map(({ plugin }) => plugin)]);
		const left = entry.failed.filter(({ plugin }) => !reloaded.has(plugin));
		if (left.length === entry.failed.length) return;
		this.#set(host, left);
	}

	/** A runner's report of session `session`'s worker. */
	worker(session: string, report: WorkerPluginsReport): void {
		switch (report.kind) {
			case "ready":
				// A new worker of the session: its entry is its own.
				this.#hosts.delete(session);
				this.#set(session, failedPlugins(report.report.failed));
				return;
			case "reloaded":
				this.reloaded(session, report.report);
				return;
			case "exited":
				if (this.#hosts.delete(session)) this.#publish();
				return;
		}
	}

	/** Sets `host`'s entry to `failed` (a new host goes last) and publishes the entries. */
	#set(host: string, failed: readonly FailedPlugin[]): void {
		this.#hosts.set(host, { host, failed: [...failed] });
		this.#publish();
	}

	/** Publishes the entries: unchanged ones as the same objects. */
	#publish(): void {
		this.followed.set([...this.#hosts.values()]);
	}
}
