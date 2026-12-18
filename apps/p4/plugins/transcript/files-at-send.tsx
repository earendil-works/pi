// How a send outside a session uploads its held files (`FilesAtSend`): the `attach` parts rendered where the session
// the send made writes, until the send settles; the first `Attach` they report uploads the files there. Each `upload`
// call is an attempt with one cancellation scope, from the wait for the report through the files landing: a later call
// (the host trying another session), the send's end or the caller's context ends it, its uploads aborted at once and
// nothing of it shown after.
//
// The parts render in a page hold (`FilesAtSendHold`), not in the composer: a send goes on when its composer goes (the
// person leaves the start screen while the session is made), as its uploads do (`uploads.ts`). The sends are this
// running code's, per page host. The hold's end (a reload of this plugin: nothing renders the parts of the code before
// it) is remembered for every send the code started: an attempt under way ends with "the files didn't upload", and one
// begun after it is refused so, before any part is asked; a submit already out keeps its own outcome.

import { awaitWithContext, type Host, withAbortSignal } from "@earendil-works/p4/v1";
import type { MentionWhere } from "@earendil-works/p4/v1/mentions";
import { useHost } from "@earendil-works/p4/v1/web";
import { useCallback, useEffect, useSyncExternalStore } from "react";
import { Attachers, type PartsReport } from "./attachers.tsx";
import { toParts } from "./chips.tsx";
import type { FilesAtSend } from "./contract.web.ts";
import type { Deferred } from "./uploads.ts";

/** One send's `FilesAtSend`, with whether its files failed it (else the send's own refusal) and its end. */
export type SendFiles = FilesAtSend & {
	/** Whether its files failed it (else the send's own refusal, or the code that ran it went away). */
	readonly failed: () => boolean;
	/** Ends the attempt under way and lets go of the `attach` parts rendered for it: once the send settled. */
	readonly end: () => void;
};

/**
 * The page's sends of held files (see the file's head): `filesAt(files, notUploaded)` makes one send's `SendFiles`
 * (`notUploaded`: the words of files that didn't upload).
 */
export function useFilesAtSend(): (files: Deferred, notUploaded: string) => SendFiles {
	const sends = sendsOf(useHost());
	return useCallback((files: Deferred, notUploaded: string) => sendFiles(files, sends, notUploaded), [sends]);
}

/**
 * The `attach` parts every send under way asked for, for the page's life (a page hold of the web facet); its end ends
 * every send the running code started (see the file's head).
 */
export function FilesAtSendHold() {
	const sends = sendsOf(useHost());
	const targets = useSyncExternalStore(sends.subscribe, sends.targets);
	useEffect(() => sends.mount(), [sends]);
	return targets.map((target) => <Attachers key={target.key} onReport={target.report} where={target.where} />);
}

/** Where an attempt's files upload: the `attach` parts rendered at `where`, their report going to `report`. */
type Target = {
	readonly key: string;
	readonly where: MentionWhere;
	readonly report: (report: PartsReport) => void;
	/** Once the parts know (`attach` or `none`). */
	readonly known: Promise<KnownReport>;
};

/** An `attach` report that knows. */
type KnownReport = Exclude<PartsReport, { readonly kind: "loading" }>;

/** A send the hold's end ends. */
type Ending = { readonly ended: () => void };

/** The running code's sends of held files on one page host: the targets rendered, and the sends the hold's end ends. */
type Sends = {
	readonly targets: () => readonly Target[];
	readonly subscribe: (changed: () => void) => () => void;
	readonly add: (target: Target) => void;
	readonly remove: (target: Target) => void;
	/** Whether the hold ended (nothing renders the parts any more). */
	readonly over: () => boolean;
	readonly live: Set<Ending>;
	/** The hold mounted until the returned call (see `mount`'s body). */
	readonly mount: () => () => void;
};

/** The running code's sends, by page host: made again by new code after a reload of the plugin. */
const made = new WeakMap<Host, Sends>();

/** The sends of page host `host` (one per host and running code). */
function sendsOf(host: Host): Sends {
	let sends = made.get(host);
	if (sends === undefined) {
		sends = madeSends();
		made.set(host, sends);
	}
	return sends;
}

const NO_TARGETS: readonly Target[] = [];

/** A host's sends (see `Sends`). */
function madeSends(): Sends {
	let targets = NO_TARGETS;
	let mounted = 0;
	let over = false;
	const listeners = new Set<() => void>();
	const live = new Set<Ending>();
	const set = (next: readonly Target[]) => {
		targets = next;
		for (const changed of listeners) changed();
	};
	return {
		targets: () => targets,
		subscribe: (changed) => {
			listeners.add(changed);
			return () => listeners.delete(changed);
		},
		add: (target) => set([...targets, target]),
		remove: (target) => set(targets.filter((each) => each !== target)),
		over: () => over,
		live,
		mount: () => {
			mounted++;
			return () => {
				mounted--;
				// A remount of the same code (StrictMode's replay) mounts again in the same commit: only a hold gone for good
				// ends the sends.
				queueMicrotask(() => {
					if (mounted > 0 || over) return;
					over = true;
					for (const send of [...live]) send.ended();
				});
			};
		},
	};
}

/** The `SendFiles` of a send's held files `files`, kept in `sends.live` until it ends (see the file's head). */
function sendFiles(files: Deferred, sends: Sends, notUploaded: string): SendFiles {
	let failed = false;
	let ended = false;
	let current: { readonly target: Target; readonly scope: AbortController } | undefined;
	const drop = (why?: Error) => {
		if (current === undefined) return;
		const { target, scope } = current;
		current = undefined;
		scope.abort(why);
		sends.remove(target);
	};
	const self: Ending = {
		ended: () => {
			ended = true;
			drop(new Error(notUploaded));
		},
	};
	sends.live.add(self);
	return {
		upload: async (where, context) => {
			// The code that renders the parts is gone: no part would answer, and the files stay with the code that held them.
			if (ended || sends.over()) throw new Error(notUploaded);
			drop();
			failed = false;
			const scope = new AbortController();
			const target = targetAt(where);
			current = { target, scope };
			sends.add(target);
			const within = withAbortSignal(scope.signal, context);
			const report = await awaitWithContext(target.known, within);
			if (report.kind === "none") {
				failed = true;
				files.refuse(report.why);
				throw new Error(report.why);
			}
			const landed = await files.upload(report.attach, within);
			if (landed === undefined) {
				failed = true;
				throw new Error(notUploaded);
			}
			return toParts(landed);
		},
		failed: () => failed,
		end: () => {
			drop();
			sends.live.delete(self);
		},
	};
}

/** A target at `where`, its `known` resolved by the first report that knows. */
function targetAt(where: MentionWhere): Target {
	const { promise, resolve } = Promise.withResolvers<KnownReport>();
	return {
		key: crypto.randomUUID(),
		where,
		report: (report) => {
			if (report.kind !== "loading") resolve(report);
		},
		known: promise,
	};
}
