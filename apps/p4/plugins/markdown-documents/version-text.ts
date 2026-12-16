// A version's Markdown on the page: read once per version shown (`readVersion`, through the view's action). A version
// is written once and never changed, so its text read once can't go stale; what changes, the newest version's number,
// the view follows (`newest`). While the next version is read, the text read last stays, named by its own version, so
// the document neither blanks nor shows one version's text under another's number. A read no longer wanted (a step past
// its version, the view gone) is aborted: a version may be 2 MiB.

import { withAbortSignal } from "@earendil-works/p4/v1";
import { type Access, useAction } from "@earendil-works/p4/v1/web";
import { useEffect, useEffectEvent, useMemo, useState } from "react";
import type { DocumentKind } from "./contract.ts";

/** One ask of a version's text: a new object for each Read snapshot and version, so a return to a version asks anew. */
type Request = { readonly read: Access<typeof DocumentKind.contract, "read">; readonly version: number };

/** A version's text as the view shows it: the version it is, its Markdown, and whether another is being read. */
export type ShownText =
	| { readonly kind: "loading" }
	| { readonly kind: "text"; readonly version: number; readonly markdown: string; readonly reading: boolean }
	| { readonly kind: "failed"; readonly error: string };

/** What a read answered, for the request it was asked by. */
type Loaded = {
	readonly request: Request;
	readonly answer:
		| { readonly kind: "text"; readonly version: number; readonly markdown: string }
		| { readonly kind: "failed"; readonly error: string };
};

/**
 * Version `version`'s Markdown, read with `read`: the text read last while it loads (`reading`), its refusal's words
 * if it was refused, nothing before the first answer.
 */
export function useVersionText(read: Request["read"], version: number): ShownText {
	const action = useAction(read);
	const run = useEffectEvent(action.overlap);
	const request = useMemo((): Request => ({ read, version }), [read, version]);
	const [loaded, setLoaded] = useState<Loaded>();
	useEffect(() => {
		let current = true;
		const wanted = new AbortController();
		void run((ctx) =>
			request.read.readVersion({ version: request.version }, withAbortSignal(wanted.signal, ctx)),
		).then((answer) => {
			if (!current) return;
			setLoaded({
				request,
				answer:
					answer.kind === "done"
						? { kind: "text", version: answer.value.version, markdown: answer.value.markdown }
						: answer,
			});
		});
		return () => {
			current = false;
			wanted.abort();
		};
	}, [request]);
	return useMemo((): ShownText => {
		if (loaded === undefined) return { kind: "loading" };
		const reading = loaded.request !== request;
		if (loaded.answer.kind === "failed") return reading ? { kind: "loading" } : loaded.answer;
		return { ...loaded.answer, reading };
	}, [loaded, request]);
}
