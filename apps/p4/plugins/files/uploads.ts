// The Files pane's uploads (`useUploads`), into any folder of one machine: each file has its own abort from its
// selection on. First its name is checked in its folder (its last component not followed): confirmed absent and no
// other upload of the pane's checking or sending that name, it is sent at once; there already (a link too), or another
// upload of the name under way (two picks of one name, or one dropped while the first is sent), it asks first (Replace
// or Cancel); a failed check shows the failure. Then its bytes go through `sendFile` (`send.ts`, the one seam an upload
// engine plugs in at). One name in one folder has one upload under way at a time: a Replace while another of its name
// is under way waits (shown as checking) until that one settled, then sends, so the later choice lands last. Cancel at
// any step ends it, and every step after an await checks it, so a cancelled upload never lands; the pane's end cancels
// every upload under way, as Cancel does (nothing would show it or its failure). A landing tells its folder to read
// itself again (`onLanded`); a failure stays until dismissed (Cancel) or tried again (Retry: from the name's check).

import { BACKGROUND_CONTEXT, withAbortSignal } from "@earendil-works/p4/v1";
import { useErrorText, useMessages } from "@earendil-works/p4/v1/web";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FilesAccess } from "./machine-files.ts";
import { messages } from "./messages.ts";
import { SendFailed, sendFile } from "./send.ts";

/** One file's upload: its card's place (its folder) and words, the same object while it is under way. */
export type Upload = {
	readonly id: number;
	readonly folder: string;
	readonly name: string;
	readonly size: number;
};

/** How an upload stands, as its card shows it: a byte sent changes only this. */
export type UploadState =
	| { readonly kind: "checking" }
	| { readonly kind: "asking" }
	| { readonly kind: "sending"; readonly sent: number }
	| { readonly kind: "failed"; readonly error: string };

/** What the pane does with its uploads. */
export type Uploads = {
	/** The uploads under way, in the order picked: one array while none starts or ends. */
	readonly uploads: readonly Upload[];
	/** Each upload's state, by id. */
	readonly states: ReadonlyMap<number, UploadState>;
	/** Uploads `picked` into folder `folder`. */
	start(picked: readonly File[], folder: string): void;
	/** Sends an upload asking about a name already there, replacing it. */
	replace(id: number): void;
	/** Tries a failed upload again, from the name's check. */
	retry(id: number): void;
	/** Ends an upload at any step (or dismisses a failed one): nothing of it lands. */
	cancel(id: number): void;
};

/** One upload under way: its file, its folder and its abort (Cancel). */
type Job = { readonly file: File; readonly folder: string; readonly cancelled: AbortController };

/** An upload checking its name or sending: settled once it landed, failed, or was cancelled. */
type Flying = { readonly job: Job; readonly settled: Promise<void> };

/** An upload's first state: its name being checked. */
const CHECKING: UploadState = { kind: "checking" };

/** The uploads of machine `files` (see the file's head); `onLanded(folder)` after each landing in `folder`. */
export function useUploads(files: FilesAccess, onLanded: (folder: string) => void): Uploads {
	const { t } = useMessages(messages);
	const errorText = useErrorText();
	const [uploads, setUploads] = useState<readonly Upload[]>([]);
	const [states, setStates] = useState<ReadonlyMap<number, UploadState>>(new Map());
	// The uploads by id: what Replace sends, Retry starts again and Cancel aborts.
	const jobs = useRef(new Map<number, Job>());
	// The uploads checking their name or sending, by id: one name in one folder has one at a time.
	const flying = useRef(new Map<number, Flying>());
	const next = useRef(0);
	useEffect(() => {
		const all = jobs.current;
		return () => {
			for (const job of all.values()) job.cancelled.abort();
		};
	}, []);
	const update = useCallback((id: number, state: UploadState | undefined) => {
		if (state !== undefined) {
			setStates((shown) => (shown.has(id) ? new Map(shown).set(id, state) : shown));
			return;
		}
		jobs.current.delete(id);
		setUploads((shown) => shown.filter((upload) => upload.id !== id));
		setStates((shown) => {
			const left = new Map(shown);
			left.delete(id);
			return left;
		});
	}, []);
	const failed = useCallback(
		(error: unknown) => {
			if (!(error instanceof SendFailed)) return errorText(error);
			return t(error.status === 403 ? "uploadRefused" : "uploadFailed");
		},
		[t, errorText],
	);
	const send = useCallback(
		async (id: number, { file, folder, cancelled }: Job) => {
			const { signal } = cancelled;
			update(id, { kind: "sending", sent: 0 });
			try {
				await sendFile(
					file,
					{ files, folder, name: file.name },
					(sent) => update(id, { kind: "sending", sent }),
					signal,
				);
				if (signal.aborted) return;
				update(id, undefined);
				onLanded(folder);
			} catch (error) {
				if (!signal.aborted) update(id, { kind: "failed", error: failed(error) });
			}
		},
		[files, update, onLanded, failed],
	);
	const check = useCallback(
		async (id: number, job: Job) => {
			const { signal } = job.cancelled;
			// Another upload to the name under way: this one would replace it on landing, so it asks first (one under
			// way when the check starts is either still under way, or landed and found by the check).
			if (ahead(flying.current, id, job) !== undefined) {
				update(id, { kind: "asking" });
				return;
			}
			update(id, CHECKING);
			try {
				const ctx = withAbortSignal(signal, BACKGROUND_CONTEXT);
				const found = await files.entry({ folder: job.folder, name: job.file.name }, ctx);
				if (signal.aborted) return;
				// Only a confirmed absence sends without asking.
				if (found.kind === "absent") await send(id, job);
				else update(id, { kind: "asking" });
			} catch (error) {
				if (!signal.aborted) update(id, { kind: "failed", error: errorText(error) });
			}
		},
		[files, send, update, errorText],
	);
	const start = useCallback(
		(picked: readonly File[], folder: string) => {
			for (const file of picked) {
				const id = next.current++;
				const job = { file, folder, cancelled: new AbortController() };
				jobs.current.set(id, job);
				const upload: Upload = { id, folder, name: file.name, size: file.size };
				setUploads((shown) => [...shown, upload]);
				setStates((shown) => new Map(shown).set(id, CHECKING));
				fly(flying.current, id, job, check(id, job));
			}
		},
		[check],
	);
	const replace = useCallback(
		async (id: number) => {
			const job = jobs.current.get(id);
			if (job === undefined || job.cancelled.signal.aborted) return;
			// Another of the name under way: this one sends once that settled (and any that took its turn meanwhile).
			for (
				let before = ahead(flying.current, id, job);
				before !== undefined;
				before = ahead(flying.current, id, job)
			) {
				update(id, CHECKING);
				await before;
				if (job.cancelled.signal.aborted) return;
			}
			fly(flying.current, id, job, send(id, job));
		},
		[send, update],
	);
	const retry = useCallback(
		(id: number) => {
			const job = jobs.current.get(id);
			if (job === undefined) return;
			// A new abort: the failed try's ended with it.
			const again = { ...job, cancelled: new AbortController() };
			jobs.current.set(id, again);
			fly(flying.current, id, again, check(id, again));
		},
		[check],
	);
	const cancel = useCallback(
		(id: number) => {
			jobs.current.get(id)?.cancelled.abort();
			update(id, undefined);
		},
		[update],
	);
	return useMemo(
		() => ({ uploads, states, start, replace, retry, cancel }),
		[uploads, states, start, replace, retry, cancel],
	);
}

/**
 * Records upload `id` (`job`) as under way until `work` (its check, or its send) settled: `work` began already, its
 * first step taken, and nothing of it looks at `flying` before its first await.
 */
function fly(flying: Map<number, Flying>, id: number, job: Job, work: Promise<void>): void {
	const settled = work.finally(() => {
		// A Retry of the same upload may have taken its place meanwhile.
		if (flying.get(id)?.settled === settled) flying.delete(id);
	});
	flying.set(id, { job, settled });
}

/** The settling of an upload other than `id` under way to `job`'s folder and name, if one is. */
function ahead(flying: ReadonlyMap<number, Flying>, id: number, job: Job): Promise<void> | undefined {
	for (const [other, each] of flying)
		if (other !== id && each.job.folder === job.folder && each.job.file.name === job.file.name) return each.settled;
	return undefined;
}
