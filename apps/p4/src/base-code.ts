// What p4's bases are, recorded so an apply names the base files that changed (a base change is never applied live: the
// apply answers "restart needed" with the files, things-decisions 174): the page's base bundle (the inputs its build
// read), the session workers' base (the static graph of the worker entry, as each fork loads it) and the server's own
// code (the graph of its start script, `bootstrap`). Nothing is rebuilt or restarted live: an apply answers
// `restartNeeded` with the files, and `p4 restart` applies them. Recorded at the first apply, or once the owner holds
// `ControlPlugins` (`record`: a server nobody applies on or opens as the owner pays nothing), the page's build first
// (its reads would contend with the scans; the surface builds once, so a page request's build is the one taken, with
// the hashes of the bytes it read: an edit since is a change, an edit before any page request is in the build), each
// scan in Chord's base child; a Node base's file edited since the server started counts as changed (`editedSince`: the
// code loaded may be other bytes than the scan read; workers forked after the edit load the new code, those before it
// the old), so a scan later than the start misses no edit. A failed scan is reported, kept in every apply's answer
// (`not_compared`) and tried again at the next apply; a page base that did not build is recorded as never built
// (restart needed until a restart). Each recording has a deadline (`BASE_RECORD_MS`), so a hung one never holds an
// apply for good: a scan past it is killed (its base child) and kept failed, tried again at the next apply; the page's
// build is the web surface's own (its one build, its child the surface's, which p4 does not end), so past its deadline
// every apply stops waiting for it, answers it not compared and rolls out without the page's publish (`pageLate`: the
// web step would wait for the same build), and its record is added if the build ever ends. The page's deadline counts
// from the recording's start: a page request may have started the build earlier, inside Chord's web surface, which
// tells no one when (so the first apply after such a request waits a full deadline though the build began earlier;
// knowing the start would take a Chord change). An installed release records nothing: its code changes only by an
// upgrade, which restarts (the app marks its shipped root installed). The supervisor (`src/supervisor.ts`) is a process
// of its own, in none of the three bases: `p4 restart` starts a new one.

import { resolve } from "node:path";
import { awaitWithContext, BACKGROUND_CONTEXT, type Context, withAbortSignal } from "@earendil-works/chord/context";
import type { Plugins } from "@earendil-works/chord/plugins";
import { editedSince, nodeBaseInputs, processConditions, type SurfaceBuilt } from "@earendil-works/chord/surfaces";
import type { BaseComparison, EpochMs, ServerBase } from "@earendil-works/p4/v1";

/** What p4 records of its bases. */
export type BaseRecordsOptions = {
	/** The plugins component the records are added to (all they need of it). */
	readonly plugins: Pick<Plugins, "watchBase">;
	/** The page surface's build (the web surface's `build`) and its entry. */
	readonly page: { readonly entry: string; build(): Promise<SurfaceBuilt> };
	/** The server's start script: the entry of the code this process loaded. */
	readonly bootstrap: string;
	/** How a session's worker starts: its entry and Node flags (the conditions its imports resolve with). */
	readonly worker: { readonly entry: string; readonly execArgv: readonly string[] };
	/** When this process loaded its code: a base file edited after it counts as changed. */
	readonly loadedAt: EpochMs;
	/** Reports a base that did not build or scan, once per failed attempt. */
	readonly report: (base: ServerBase, error: unknown) => void;
};

/**
 * How long one base's recording may take (the page's build, a Node base's scan) before an apply answers it not
 * compared and rolls out without it. Measured (2026-12-09): on an idle machine the page's build takes about 0.4 s and
 * each scan about 0.4 s; under the gates' load the worst seen was 50, 44 and 23 s (four copies at once, load 118). Three
 * minutes is well above that. A hang holds an apply before its rollout for two deadlines at most: the page's build's
 * (counted once, from the recording's start, never again per apply), then the scans' (they start at the page's
 * deadline at the latest, and a scan tried again has its own).
 */
export const BASE_RECORD_MS = 180_000;

/** A Node base's scan: under way, recorded (its record's first comparison under way or done), or failed. */
type Scan =
	| { readonly kind: "scanning"; readonly done: Promise<void> }
	| { readonly kind: "recorded" }
	| { readonly kind: "failed"; readonly error: string };

/** The page's build as its record sees it: under way within its deadline, past it (with why), or ended. */
type PageBuild =
	| { readonly kind: "building" }
	| { readonly kind: "late"; readonly why: string }
	| { readonly kind: "ended" };

/**
 * What an apply asks of the bases' records: whether every base is compared, once it is recorded; why the page's build
 * is not waited for (`pageLate`: past its deadline, running on; the apply's web step must not wait for it either); and
 * the start of the recording without a wait (the owner's `ControlPlugins`: base edits are named from then on, before
 * any apply).
 */
export type Bases = {
	compared(context: Context): Promise<BaseComparison>;
	pageLate(): string | undefined;
	record(): void;
};

/** What a release records: nothing (its base, as its shipped plugins, changes only by an upgrade, which restarts). */
export const INSTALLED_BASES: Bases = {
	compared: async () => ({ kind: "compared" }),
	pageLate: () => undefined,
	record: () => {},
};

/** The records of a source checkout's bases, made at the first apply. */
export class BaseRecords implements Bases {
	readonly #options: BaseRecordsOptions;
	/** The server's own work, ended at its close (a context made with a signal): a scan's child is killed then. */
	readonly #own: Context;
	/**
	 * The wait for the page base's record (built, or recorded as never built, and its first comparison done), once
	 * started: it settles when the record does or when its deadline passes, whichever is first.
	 */
	#page: Promise<void> | undefined;
	/** Where the page's build stands: what `compared` and `pageLate` answer for it. */
	#pageBuild: PageBuild = { kind: "building" };
	readonly #scans = new Map<"server" | "worker", Scan>();

	constructor(options: BaseRecordsOptions, own: Context) {
		this.#options = options;
		this.#own = own;
	}

	/**
	 * Waits until every base is recorded or past its deadline (bounded by `context` and the server's close; the first
	 * call starts the recording: the page's build, then each Node base's scan), a failed scan tried again first; whether
	 * every base was compared, or which were not and why. A page build past its deadline is answered not compared at
	 * once while it runs on; a scan past its own is killed and answered not compared.
	 */
	async compared(context: Context): Promise<BaseComparison> {
		// The server's own context has a signal (`withCancel`): its close ends the wait.
		const bounded = withAbortSignal(this.#own.abortSignal!, context);
		// A caller already gone starts nothing: a build it started would be the page surface's one build, failed for
		// good on a file broken at that moment (a page base is never rebuilt: the page serves it until a restart). Work
		// started for a live caller stays the server's: a caller leaving later ends only its own wait.
		bounded.abortSignal?.throwIfAborted();
		const page = this.#page ?? this.#start();
		await awaitWithContext(page, bounded);
		for (const [base, scan] of this.#scans) if (scan.kind === "failed") this.#scan(base, page);
		const failed: { base: ServerBase; error: string }[] = [];
		if (this.#pageBuild.kind === "late") failed.push({ base: "web", error: this.#pageBuild.why });
		for (const [base, scan] of this.#scans) {
			if (scan.kind === "scanning") await awaitWithContext(scan.done, bounded);
			const now = this.#scans.get(base);
			if (now?.kind === "failed") failed.push({ base, error: now.error });
		}
		return failed.length === 0 ? { kind: "compared" } : { kind: "not_compared", failed };
	}

	/** Why the page's build is not waited for: past its deadline, it runs on; `undefined` within it or once it ended. */
	pageLate(): string | undefined {
		return this.#pageBuild.kind === "late" ? this.#pageBuild.why : undefined;
	}

	/** Starts the recording in the server's own work if nothing started it: the page's build, then the scans. */
	record(): void {
		if (this.#own.abortSignal?.aborted === true) return;
		if (this.#page === undefined) this.#start();
	}

	/**
	 * Starts the recording: the page's record, then each Node base's scan behind it (after it, so their reads don't
	 * contend; at its deadline at the latest, so a hung build holds no scan).
	 */
	#start(): Promise<void> {
		const recorded = this.#recordPage().finally(() => {
			this.#pageBuild = { kind: "ended" };
		});
		const deadline = AbortSignal.timeout(BASE_RECORD_MS);
		// Bounded by the deadline alone: each apply's own wait ends at the server's close, and scans then end at once.
		const page = awaitWithContext(recorded, withAbortSignal(deadline, BACKGROUND_CONTEXT)).catch((error: unknown) => {
			if (!deadline.aborted) throw error;
			// The deadline ends the wait, not the build (unless the build ended in the same turn).
			if (this.#pageBuild.kind === "ended") return;
			const why = late("the page's base build");
			this.#pageBuild = { kind: "late", why };
			this.#options.report("web", new Error(why));
		});
		this.#page = page;
		for (const base of ["server", "worker"] as const) this.#scan(base, page);
		return page;
	}

	/** Builds the page's base (or takes the build a page request made) and adds its record; a failed one never built. */
	async #recordPage(): Promise<void> {
		const { plugins, page, report } = this.#options;
		const built = await page.build();
		// The server's close ended the build: nothing to report or record.
		if (this.#own.abortSignal?.aborted === true) return;
		if (built.kind === "built") return plugins.watchBase(built.inputs);
		report("web", built.error);
		return plugins.watchBase(new Map([[resolve(page.entry), NOT_BUILT]]));
	}

	/** Scans the Node base `base` once `page` is recorded, and adds its record; a failure is kept until the next try. */
	#scan(base: "server" | "worker", page: Promise<void>): void {
		const { plugins, bootstrap, worker, loadedAt, report } = this.#options;
		const [entry, execArgv] = base === "server" ? [bootstrap, process.execArgv] : [worker.entry, worker.execArgv];
		const conditions = processConditions(execArgv, process.env.NODE_OPTIONS);
		const done = (async () => {
			await page;
			// The scan's own deadline from its start: past it Chord kills its base child.
			const deadline = AbortSignal.timeout(BASE_RECORD_MS);
			try {
				const inputs = await nodeBaseInputs(entry, conditions, withAbortSignal(deadline, this.#own));
				this.#scans.set(base, { kind: "recorded" });
				await plugins.watchBase(editedSince(inputs, loadedAt));
			} catch (error) {
				// The server's close ended the scan: nothing to report or keep.
				if (this.#own.abortSignal?.aborted === true) return;
				// Late only by the deadline's own rejection: a recording that failed after a scan in time keeps its error.
				const why = error === deadline.reason ? late("the scan") : undefined;
				this.#scans.set(base, { kind: "failed", error: why ?? String(error) });
				report(base, why === undefined ? error : new Error(why));
			}
		})();
		this.#scans.set(base, { kind: "scanning", done });
	}
}

/** Why a recording (`what`) is not waited for: "the scan took longer than 180 s". */
function late(what: string): string {
	return `${what} took longer than ${BASE_RECORD_MS / 1000} s`;
}

/** What a page base that did not build records for its entry: a hash no bytes have (changed until a restart). */
const NOT_BUILT = "not built at the start";
