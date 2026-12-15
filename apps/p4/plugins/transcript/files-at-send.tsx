// How a send outside a session uploads its held files (`FilesAtSend`): the `attach` parts rendered where the session
// the send made writes, until the send settles; the first `Attach` they report uploads the files there. Each `upload`
// call is an attempt with one cancellation scope, from the wait for the report through the files landing: a later call
// (the host trying another session), the send's end or the caller's context ends it, its uploads aborted at once and
// nothing of it shown after. The composer's end (a reload of its plugin, or the screen closing) is remembered for every
// send it started: an attempt under way ends with "the files didn't upload", and one begun after it is refused so,
// before any part is asked (nothing would render them); a submit already out keeps its own outcome.

import { awaitWithContext, withAbortSignal } from "@earendil-works/p4/v1";
import type { MentionWhere } from "@earendil-works/p4/v1/mentions";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Attachers, type PartsReport } from "./attachers.tsx";
import { toParts } from "./chips.tsx";
import type { FilesAtSend } from "./contract.web.ts";
import type { Deferred } from "./uploads.ts";

/** One send's `FilesAtSend`, with whether its files failed it (else the send's own refusal) and its end. */
export type SendFiles = FilesAtSend & {
	/** Whether its files failed it (else the send's own refusal, or its composer went away). */
	readonly failed: () => boolean;
	/** Ends the attempt under way and lets go of the `attach` parts rendered for it: once the send settled. */
	readonly end: () => void;
};

/**
 * The composer's sends of held files: `filesAt(files, notUploaded)` makes one send's `SendFiles` (`notUploaded`: the
 * words of files that didn't upload); `targets` renders the `attach` parts each one asked for. The composer's end ends
 * every send it started (see the file's head).
 */
export function useFilesAtSend(): {
	readonly filesAt: (files: Deferred, notUploaded: string) => SendFiles;
	readonly targets: ReactNode;
} {
	const [targets, setTargets] = useState<readonly Target[]>(NO_TARGETS);
	// The sends the composer's end ends, until each settled.
	const live = useRef(new Set<Ending>());
	useEffect(() => {
		const sends = live.current;
		return () => {
			for (const send of sends) send.composerEnded();
		};
	}, []);
	const filesAt = useCallback(
		(files: Deferred, notUploaded: string) => sendFiles(files, setTargets, live.current, notUploaded),
		[],
	);
	const rendered = useMemo(
		() => targets.map((target) => <Attachers key={target.key} onReport={target.report} where={target.where} />),
		[targets],
	);
	return { filesAt, targets: rendered };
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

const NO_TARGETS: readonly Target[] = [];

/** Sets the targets rendered. */
type SetTargets = (change: (before: readonly Target[]) => readonly Target[]) => void;

/** A send the composer's end ends. */
type Ending = { readonly composerEnded: () => void };

/** The `SendFiles` of a send's held files `files`, kept in `live` until it ends (see the file's head). */
function sendFiles(files: Deferred, set: SetTargets, live: Set<Ending>, notUploaded: string): SendFiles {
	let failed = false;
	let ended = false;
	let current: { readonly target: Target; readonly scope: AbortController } | undefined;
	const drop = (why?: Error) => {
		if (current === undefined) return;
		const { target, scope } = current;
		current = undefined;
		scope.abort(why);
		set((before) => before.filter((each) => each !== target));
	};
	const self: Ending = {
		composerEnded: () => {
			ended = true;
			drop(new Error(notUploaded));
		},
	};
	live.add(self);
	return {
		upload: async (where, context) => {
			// Its composer is gone: no part would render to answer, and its files stay with the code that held them.
			if (ended) throw new Error(notUploaded);
			drop();
			failed = false;
			const scope = new AbortController();
			const target = targetAt(where);
			current = { target, scope };
			set((before) => [...before, target]);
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
			live.delete(self);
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
