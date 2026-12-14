// What a viewer loads of its file before it draws it (`useViewerLoad`): asked once per file through the viewer's
// `useAction`, in a context aborted when the viewer leaves or the file changes (never for another language or another
// `onStatus`: a download asked again would restart a sound and fetch a picture again); an answer that comes after is
// dropped (and released), a failure reported to the card (`onStatus`, the latest one) in the error's words; and a
// file's bytes as the viewers fetch them (`bytesOf`).

import { type Context, withAbortSignal } from "@earendil-works/p4/v1";
import { useAction } from "@earendil-works/p4/v1/web";
import { useEffect, useEffectEvent, useState } from "react";
import type { ViewedFile, ViewerStatus } from "./contract.web.ts";

/** A viewer's load: its value, and what releases it once the viewer no longer shows it (a blob URL). */
export type Loaded<T> = { readonly value: T; readonly release?: () => void };

/**
 * What `load` (a function of the viewer's module: one per viewer) answers for `file`, `undefined` while it loads or
 * after it failed (said through `onStatus`).
 */
export function useViewerLoad<T>(
	file: ViewedFile,
	load: (file: ViewedFile, ctx: Context) => Promise<Loaded<T>>,
	onStatus: (status: ViewerStatus) => void,
): T | undefined {
	const action = useAction();
	const [loaded, setLoaded] = useState<{ readonly file: ViewedFile; readonly value: T }>();
	// The run of the language now, its status said to the latest `onStatus`, without asking the file again; a new file's
	// load goes at once, the one before aborted (`overlap`).
	const ask = useEffectEvent(action.overlap);
	const failed = useEffectEvent((text: string) => onStatus({ kind: "failed", text }));
	useEffect(() => {
		const aborted = new AbortController();
		let release: (() => void) | undefined;
		void ask((ctx) => load(file, withAbortSignal(aborted.signal, ctx))).then((result) => {
			// Released at once when the viewer left meanwhile: nothing would release it later.
			if (aborted.signal.aborted) return result.kind === "done" ? result.value.release?.() : undefined;
			if (result.kind === "failed") return failed(result.error);
			release = result.value.release;
			setLoaded({ file, value: result.value.value });
		});
		return () => {
			aborted.abort();
			release?.();
		};
	}, [file, load]);
	return loaded?.file === file ? loaded.value : undefined;
}

/** File `file`'s bytes through a single-use download address, `undefined` when the route answers otherwise. */
export async function bytesOf(file: ViewedFile, ctx: Context): Promise<Blob | undefined> {
	const response = await fetch(await file.url("once", ctx), { signal: ctx.abortSignal });
	return response.ok ? await response.blob() : undefined;
}
