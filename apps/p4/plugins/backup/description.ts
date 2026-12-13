// The server store's description at the target (`Description`): what a restore tells this Pi's backup from the others
// by (`backupsAt`): the machine it runs on, when it last backed up (a slot of any of its stores went up: the server
// store's own, or a session's through the relay) and how many sessions it holds. Written after the first slot of a
// run, then after a slot once a minute has passed since the last write to the same target: a write per slot would
// double the requests, and the time a person reads is a minute's, so the time is at most a minute behind the last
// slot. A new count is written at the next slot, within the minute too (it changes with the server store's own rows,
// whose slot follows within seconds), and so is another target. The writes run one at a time, each taking what is
// newest at its turn, so an older one never lands over a newer one. A failed write is tried again at the next slot,
// never failing the upload.

import { hostname } from "node:os";
import { type Context, type EpochMs, epochNow } from "@earendil-works/p4/v1";
import type { BackupTargetId } from "./contract.ts";
import type { OpenTarget } from "./targets.ts";

/** The machine this server runs on, as its backup names it to a restore: its host name, without `.local`. */
const MACHINE = hostname().replace(/\.local$/, "");

/** How long after a write to a target a slot leaves the description as it is (see the file's head). */
const DESCRIBE_EVERY_MS = 60_000;

/**
 * The server store's description (see the file's head): its target opened by `open` (the chosen one's id `target`),
 * its store named by `name`, its session count read by `sessions`.
 */
export class Description {
	readonly #open: (context: Context) => Promise<OpenTarget>;
	readonly #target: () => BackupTargetId | undefined;
	readonly #name: () => string;
	readonly #sessions: () => number;
	/** When the latest slot of this run went up; `undefined` before one did (nothing to describe yet). */
	#backedUpAt: EpochMs | undefined;
	/** The last write asked for: when, to which target, and the count it gives; `undefined` before one, or one failed. */
	#written:
		| { readonly at: EpochMs; readonly target: BackupTargetId | undefined; readonly sessions: number }
		| undefined;
	/** The write queued last: each runs once the one before settled (none rejects). */
	#queue: Promise<void> = Promise.resolve();

	constructor(
		open: (context: Context) => Promise<OpenTarget>,
		target: () => BackupTargetId | undefined,
		name: () => string,
		sessions: () => number,
	) {
		this.#open = open;
		this.#target = target;
		this.#name = name;
		this.#sessions = sessions;
	}

	/** A slot went up now: written unless a write to the same target in the last minute gave the same count. */
	backedUp(context: Context): Promise<void> {
		const now = epochNow();
		this.#backedUpAt = now;
		const written = this.#written;
		// A clock set back since the last write (`now` before it) writes at once, else nothing would until it caught up.
		const recent = written !== undefined && now >= written.at && now - written.at < DESCRIBE_EVERY_MS;
		if (recent && written.target === this.#target() && written.sessions === this.#sessions()) {
			return Promise.resolve();
		}
		return this.#write(now, context);
	}

	/** Queues a write asked for at `at`, its fields read at its turn. */
	#write(at: EpochMs, context: Context): Promise<void> {
		// Taken at once: slots going up before its turn don't queue another.
		this.#written = { at, target: this.#target(), sessions: this.#sessions() };
		const run = this.#queue.then(() => this.#put(at, context));
		this.#queue = run;
		return run;
	}

	/**
	 * Writes the description as it stands now (`at` when no slot's time is newer); a failure clears what was taken, so
	 * the next slot writes.
	 */
	async #put(at: EpochMs, context: Context): Promise<void> {
		const meta = { name: MACHINE, backedUpAt: this.#backedUpAt ?? at, sessions: this.#sessions() };
		try {
			const target = await this.#open(context);
			try {
				await target.remote.putMeta(this.#name(), meta, context);
			} finally {
				await target.close(context);
			}
		} catch {
			this.#written = undefined;
		}
	}
}
