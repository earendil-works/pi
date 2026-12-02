// The base's app route rendering an app view (target §21, "App addresses"): once the reading runs the app, its view
// gets the workspace the reader is let in at (`info.app.highest`) and a route whose value is the opened workspace (none:
// the app's start) and whose `inner` is the opened workspace's pane's piece; a change goes to the host as the app's
// whole piece (`open` in front). The reading itself (`useAppReading`) and what the host does with its other answers
// are the host's: the page host (`usePageView`) and `HostedView`.

import type { OnPiece, ViewRoute } from "@earendil-works/p4/v1/web";
import { useMemo, useRef } from "react";
import type { AppReading } from "./app-address.ts";
import { useSamePiece } from "./hosted-route.ts";
import type { WorkspaceEntry } from "./views.ts";

/** App view `entry` run as `run` reads it, its changes going to `onPiece` as the app's whole piece. */
export function AppRun({
	entry,
	run,
	onPiece,
}: {
	readonly entry: WorkspaceEntry;
	readonly run: Extract<AppReading, { readonly kind: "run" }>;
	readonly onPiece: OnPiece;
}) {
	const latest = useRef(onPiece);
	latest.current = onPiece;
	const inner = useSamePiece(run.inner);
	const route = useMemo<ViewRoute<string | undefined>>(() => {
		const piece = (open: string | undefined, rest: readonly string[] = []) =>
			open === undefined ? [] : [open, ...rest];
		return {
			value: run.open,
			inner,
			go: (open, rest) => latest.current(piece(open, rest), "push"),
			replace: (open, rest) => latest.current(piece(open, rest), "replace"),
		};
	}, [run.open, inner]);
	return <entry.View workspace={run.workspace} route={route} />;
}
