// What a viewer loads of its file before it draws it (`useViewerLoad`): asked once per file through the viewer's
// `useAction`, in a context aborted when the viewer leaves or the file changes (never for another language or another
// `onStatus`: a download asked again would restart a sound and fetch a picture again); an answer that comes after is
// dropped (and released), a failure reported to the File pane (`onStatus`, the latest one) in the error's words; a file's
// text as the viewers that draw it load it (`useViewerText`: shown once read, failed for a file past what `Files.read`
// answers as text); and a file's bytes as the viewers fetch them (`bytesOf`).

import { type Context, withAbortSignal } from "@earendil-works/pi-roam/v1";
import { useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useEffectEvent, useState } from "react";
import type { ViewedFile, ViewerStatus } from "./contract.web.ts";
import { messages } from "./messages.ts";

/** A viewer's load: its value, and what releases it once the viewer no longer shows it (a blob URL). */
export type Loaded<T> = { readonly value: T; readonly release?: () => void };

/**
 * What `load` (a function of the viewer's module: one per viewer) answers for `file` (a viewed file, or what a quick
 * look loads from), `undefined` while it loads or after it failed (said through `onStatus`).
 */
export function useViewerLoad<F, T>(
	file: F,
	load: (file: F, ctx: Context) => Promise<Loaded<T>>,
	onStatus: (status: ViewerStatus) => void,
): T | undefined {
	const action = useAction();
	const [loaded, setLoaded] = useState<{ readonly file: F; readonly value: T }>();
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

/**
 * File `file`'s text once read (`undefined` while it loads, after it failed, and for a file past what `Files.read`
 * answers as text, which says it can't be shown here), its status reported through `onStatus`.
 */
export function useViewerText(file: ViewedFile, onStatus: (status: ViewerStatus) => void): string | undefined {
	const { t } = useMessages(messages);
	const text = useViewerLoad(file, textOf, onStatus);
	const status = text === undefined ? undefined : text === null ? "tooLarge" : "shown";
	useEffect(() => {
		if (status === "shown") onStatus({ kind: "shown" });
		else if (status === "tooLarge") onStatus({ kind: "failed", text: t("tooLarge") });
	}, [status, onStatus, t]);
	return text ?? undefined;
}

/** `file`'s text, `null` when `read` answers none. */
async function textOf(file: ViewedFile, ctx: Context): Promise<Loaded<string | null>> {
	return { value: (await file.text(ctx)) ?? null };
}

/** File `file`'s bytes through a single-use download address, `undefined` when the route answers otherwise. */
export async function bytesOf(file: ViewedFile, ctx: Context): Promise<Blob | undefined> {
	return await bytesAt(await file.url("once", ctx), ctx);
}

/** The bytes download address `url` answers, `undefined` when it answers otherwise (its sign-in refused, the file gone). */
export async function bytesAt(url: string, ctx: Context): Promise<Blob | undefined> {
	const response = await fetch(url, { signal: ctx.abortSignal });
	return response.ok ? await response.blob() : undefined;
}
