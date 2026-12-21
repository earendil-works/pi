// The Files pane's uploads (`useUploads`), into any folder of one machine.
// A name there already, or with another upload of it under way, asks first (Replace or Cancel). One name in one folder
// has one upload under way at a time: a Replace waits until the other settled, so the later choice lands last. Every
// step after an await checks Cancel, so a cancelled upload never lands; the pane's end cancels every upload under way
// (nothing would show it or its failure). A landing needs nothing more here: the server reads the folder's listings
// again.

import { withAbortSignal } from "@earendil-works/pi-roam/v1";
import { useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FilesAccess } from "./machine-files.ts";
import { messages } from "./messages.ts";
import { LANDED, sendFile } from "./send.ts";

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

/**
 * A listing's uploads where the reader may upload (a reader with Use on the machine): those under way, the device's
 * picker opened for a folder ("Upload here…"), and files dropped on a folder.
 */
export type Sending = {
	readonly uploads: Uploads;
	readonly onUpload: (folder: string) => void;
	readonly onFiles: (picked: readonly File[], folder: string) => void;
};

/** One upload under way: its file, its folder and its abort (Cancel). */
type Job = { readonly file: File; readonly folder: string; readonly cancelled: AbortController };

/** An upload checking its name or sending: settled once it landed, failed, or was cancelled. */
type Flying = { readonly job: Job; readonly settled: Promise<void> };

/** An upload's first state: its name being checked. */
const CHECKING: UploadState = { kind: "checking" };

/** The uploads of machine `files` (see the file's head). */
export function useUploads(files: FilesAccess): Uploads {
	const { t } = useMessages(messages);
	// Each step's call: its refusal in the reader's words; the uploads keep their own state per upload, and several go
	// at once (`overlap`).
	const { overlap } = useAction(files);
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
	const send = useCallback(
		async (id: number, { file, folder, cancelled }: Job) => {
			const { signal } = cancelled;
			update(id, { kind: "sending", sent: 0 });
			const sent = await overlap((ctx) =>
				sendFile(
					file,
					{ files, folder, name: file.name },
					(sent) => update(id, { kind: "sending", sent }),
					signal,
					ctx,
				),
			);
			if (signal.aborted) return;
			if (sent.kind === "failed") update(id, { kind: "failed", error: sent.error });
			else if (sent.value !== LANDED)
				update(id, { kind: "failed", error: t(sent.value === 403 ? "uploadRefused" : "uploadFailed") });
			else update(id, undefined);
		},
		[files, update, overlap, t],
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
			const found = await overlap((ctx) =>
				files.entry({ folder: job.folder, name: job.file.name }, withAbortSignal(signal, ctx)),
			);
			if (signal.aborted) return;
			// Only a confirmed absence sends without asking.
			if (found.kind === "failed") update(id, { kind: "failed", error: found.error });
			else if (found.value.kind === "absent") await send(id, job);
			else update(id, { kind: "asking" });
		},
		[files, send, update, overlap],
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
