// How a send outside a session uploads its held files (`FilesAtSend`): the `attach` parts rendered where the session
// the send made writes, until the send settles; the first `Attach` they report uploads the files there. Each `upload`
// call is an attempt with one cancellation scope, from the wait for the report through the files landing: a later call
// (the host trying another session), the send's end, the caller's context or the composer going away ends it, its
// uploads aborted at once and nothing of it shown after.

import { awaitWithContext, withAbortSignal } from "@earendil-works/p4/v1";
import type { MentionScope, MentionWhere } from "@earendil-works/p4/v1/mentions";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Attachers } from "./attachers.tsx";
import { toParts } from "./chips.tsx";
import type { AttachReport, FilesAtSend } from "./contract.web.ts";
import type { Deferred } from "./uploads.ts";

/** One send's `FilesAtSend`, with why it failed (its files, or its composer going away) and its end. */
export type SendFiles = FilesAtSend & {
	/** Whether its files failed it (else the send's own refusal). */
	readonly failed: () => boolean;
	/** Whether its composer went away (a reload of the plugin) while an attempt was under way, ending it. */
	readonly abandoned: () => boolean;
	/** Ends the attempt under way and lets go of the `attach` parts rendered for it: once the send settled. */
	readonly end: () => void;
};

/**
 * The composer's sends of held files: `filesAt(files, notUploaded)` makes one send's `SendFiles` (`notUploaded`: the
 * words of a failed file); `targets` renders the `attach` parts each one asked for. The composer going away abandons
 * every attempt under way.
 */
export function useFilesAtSend(): {
	readonly filesAt: (files: Deferred, notUploaded: string) => SendFiles;
	readonly targets: ReactNode;
} {
	const [targets, setTargets] = useState<readonly Target[]>(NO_TARGETS);
	// The sends whose attempts the composer's end abandons.
	const live = useRef(new Set<Abandonable>());
	useEffect(() => {
		const sends = live.current;
		return () => {
			for (const send of sends) send.abandon();
		};
	}, []);
	const filesAt = useCallback(
		(files: Deferred, notUploaded: string) => sendFiles(files, setTargets, live.current, notUploaded),
		[],
	);
	const rendered = useMemo(
		() =>
			targets.map((target) => (
				<Attachers key={target.key} onReport={target.report} scope={target.scope} where={target.where} />
			)),
		[targets],
	);
	return { filesAt, targets: rendered };
}

/** Where an attempt's files upload: the `attach` parts rendered at `where`, their report going to `report`. */
type Target = {
	readonly key: string;
	readonly where: MentionWhere;
	/** The attach parts' own place there: the session's workspace, where its own location applies. */
	readonly scope: MentionScope;
	readonly report: (report: AttachReport) => void;
	/** Once the parts know (`attach` or `none`). */
	readonly known: Promise<KnownReport>;
};

/** An `attach` report that knows. */
type KnownReport = Exclude<AttachReport, { readonly kind: "loading" }>;

const NO_TARGETS: readonly Target[] = [];

/** Sets the targets rendered. */
type SetTargets = (change: (before: readonly Target[]) => readonly Target[]) => void;

/** A send the composer's end abandons. */
type Abandonable = { readonly abandon: () => void };

/** The `SendFiles` of a send's held files `files`, kept in `live` while an attempt may run (see the file's head). */
function sendFiles(files: Deferred, set: SetTargets, live: Set<Abandonable>, notUploaded: string): SendFiles {
	let failed = false;
	let abandoned = false;
	// Whether an attempt is between its start and its parts (or its failure).
	let running = false;
	let current: { readonly target: Target; readonly scope: AbortController } | undefined;
	const drop = () => {
		if (current === undefined) return;
		const { target, scope } = current;
		current = undefined;
		scope.abort();
		set((before) => before.filter((each) => each !== target));
	};
	const self: Abandonable = {
		abandon: () => {
			if (!running) return;
			abandoned = true;
			drop();
		},
	};
	live.add(self);
	return {
		upload: async (where, context) => {
			drop();
			failed = false;
			const scope = new AbortController();
			const target = targetAt(where);
			current = { target, scope };
			set((before) => [...before, target]);
			const within = withAbortSignal(scope.signal, context);
			running = true;
			try {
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
			} finally {
				// A later attempt is running by now when this one was replaced.
				if (current === undefined || current.scope === scope) running = false;
			}
		},
		failed: () => failed,
		abandoned: () => abandoned,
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
		scope: { workspace: where.workspace },
		report: (report) => {
			if (report.kind !== "loading") resolve(report);
		},
		known: promise,
	};
}
