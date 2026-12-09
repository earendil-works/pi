// The Files pane's uploads (`useUploads`), into any folder of one machine: each file has its own abort from its
// selection on. First its name is checked in its folder (its last component not followed): confirmed absent, it is
// sent at once; there already (a link too), it asks first (Replace or Cancel); a failed check shows the failure. Then
// its bytes go through `sendFile` (`send.ts`, the one seam an upload engine plugs in at). Cancel at any step ends it,
// and every step after an await checks it, so a cancelled upload never lands. A landing tells its folder to read
// itself again (`onLanded`); a failure stays until dismissed (Cancel) or tried again (Retry: from the name's check).

import { BACKGROUND_CONTEXT, type Reference, withAbortSignal } from "@earendil-works/p4/v1";
import { useErrorText, useMessages } from "@earendil-works/p4/v1/web";
import { useCallback, useRef, useState } from "react";
import type { Files } from "./contract.ts";
import { messages } from "./messages.ts";
import { SendFailed, sendFile } from "./send.ts";

/** One file's upload as its card shows it. */
export type Upload = {
	readonly id: number;
	readonly folder: string;
	readonly name: string;
	readonly size: number;
	readonly state:
		| { readonly kind: "checking" }
		| { readonly kind: "asking" }
		| { readonly kind: "sending"; readonly sent: number }
		| { readonly kind: "failed"; readonly error: string };
};

/** What the pane does with its uploads. */
export type Uploads = {
	readonly uploads: readonly Upload[];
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

/** The uploads of machine `files` (see the file's head); `onLanded(folder)` after each landing in `folder`. */
export function useUploads(files: Reference<typeof Files>, onLanded: (folder: string) => void): Uploads {
	const { t } = useMessages(messages);
	const errorText = useErrorText();
	const [uploads, setUploads] = useState<readonly Upload[]>([]);
	// The uploads by id: what Replace sends, Retry starts again and Cancel aborts.
	const jobs = useRef(new Map<number, Job>());
	const next = useRef(0);
	const update = useCallback((id: number, state: Upload["state"] | undefined) => {
		if (state === undefined) jobs.current.delete(id);
		setUploads((shown) =>
			state === undefined
				? shown.filter((upload) => upload.id !== id)
				: shown.map((upload) => (upload.id === id ? { ...upload, state } : upload)),
		);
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
			update(id, { kind: "checking" });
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
				const upload: Upload = { id, folder, name: file.name, size: file.size, state: { kind: "checking" } };
				setUploads((shown) => [...shown, upload]);
				void check(id, job);
			}
		},
		[check],
	);
	const replace = useCallback(
		(id: number) => {
			const job = jobs.current.get(id);
			if (job !== undefined && !job.cancelled.signal.aborted) void send(id, job);
		},
		[send],
	);
	const retry = useCallback(
		(id: number) => {
			const job = jobs.current.get(id);
			if (job === undefined) return;
			// A new abort: the failed try's ended with it.
			const again = { ...job, cancelled: new AbortController() };
			jobs.current.set(id, again);
			void check(id, again);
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
	return { uploads, start, replace, retry, cancel };
}
