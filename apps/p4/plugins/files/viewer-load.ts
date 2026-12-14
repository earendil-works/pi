// What a viewer loads of its file before it draws it (`useViewerLoad`): asked once per file, in a context aborted when
// the viewer leaves or the file changes (never for another language or another `onStatus`: a download asked again would
// restart a sound and fetch a picture again); an answer that comes after is dropped (and released), a failure reported
// to the card (`onStatus`, the latest one) in the error's words; and a file's bytes as the viewers fetch them
// (`bytesOf`).

import { BACKGROUND_CONTEXT, type Context, withAbortSignal } from "@earendil-works/p4/v1";
import { useErrorText } from "@earendil-works/p4/v1/web";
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
	const errorText = useErrorText();
	const [loaded, setLoaded] = useState<{ readonly file: ViewedFile; readonly value: T }>();
	const failed = useEffectEvent((error: unknown) => onStatus({ kind: "failed", text: errorText(error) }));
	useEffect(() => {
		const aborted = new AbortController();
		let release: (() => void) | undefined;
		load(file, withAbortSignal(aborted.signal, BACKGROUND_CONTEXT)).then(
			(done) => {
				// Released at once when the viewer left meanwhile: nothing would release it later.
				if (aborted.signal.aborted) return done.release?.();
				release = done.release;
				setLoaded({ file, value: done.value });
			},
			(error: unknown) => aborted.signal.aborted || failed(error),
		);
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
