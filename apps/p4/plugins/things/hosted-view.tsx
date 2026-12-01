// `HostedView` (the token is `/v1/web`'s, `contract.web.ts`): a registered view of a target shown as a hosted part
// (target §21): a Super Admin tab's face, an app's session pane, a session's pane. Its host resolved the view id (by
// the view order where it resolves, `useViewOrder` with `where: "tab"`); here it is checked once more against what
// this reader is offered, so a view not installed, not offered here or never nesting shows "Not available", naming
// nothing. An app view runs through the base's app route (`useAppReading`): its corrections replace the piece in place;
// a reader the app no longer lets in sees the target's own view, whose face the host corrects. Every other view gets
// its route over the piece (`useHostedRoute`). It renders inside the current `ViewHostProvider`, so a hosted part's
// `openTarget` reaches the nearest host, and inside `InHostedView`, so what belongs to the page's top view alone (the
// top bar's slot) knows it is not.

import type { OnPiece, Target } from "@earendil-works/p4/v1/web";
// Through `/v1/web`, not by path: the page's one context, which the top bar's slot reads.
import { InHostedView, useRegistry } from "@earendil-works/p4/v1/web";
import { useEffect } from "react";
import { isAppView, useAppReading } from "./app-reading.ts";
import { AppRun } from "./app-route.tsx";
import type { HostedViewProps } from "./contract.web.ts";
import { useHostedRoute } from "./hosted-route.ts";
import { NotAvailable, NoView } from "./not-available.tsx";
import { WorkspacePages } from "./thing-page.ts";
import { type Shown, useViewOrder } from "./use-view-order.ts";

/** A registered view of `target`, hosted with its piece (see the file's head), marked as hosted. */
export function HostedViewPart(props: HostedViewProps) {
	return (
		<InHostedView>
			<Hosted {...props} />
		</InHostedView>
	);
}

/** What `HostedViewPart` shows. */
function Hosted({ target, view, piece, onPiece }: HostedViewProps) {
	const pages = useRegistry(WorkspacePages);
	const isApp = target.kind === "workspace" && isAppView(pages, view);
	const app = useAppReading(
		isApp ? view : undefined,
		isApp ? { kind: "tab", target: target.workspace } : undefined,
		piece,
	);
	// Nothing is held until the workspace kinds' pages tell whether `view` is an app view.
	const asked = useViewOrder(isApp || pages === undefined ? undefined : target, { where: "tab", asked: view });
	const own = useViewOrder(app.reading.kind === "own" ? target : undefined, { where: "tab" });
	const correction = app.reading.kind === "piece" ? app.reading.piece : undefined;
	useEffect(() => {
		if (correction !== undefined) onPiece(correction, "replace");
	}, [correction, onPiece]);
	if (pages === undefined) return null;
	if (isApp) {
		switch (app.reading.kind) {
			case "run":
				return app.entry === undefined ? null : <AppRun entry={app.entry} run={app.reading} onPiece={onPiece} />;
			case "denied":
				return <NotAvailable />;
			case "own":
				return own.kind === "view" ? (
					<HostedShown target={target} shown={own.shown} piece={[]} onPiece={onPiece} />
				) : (
					<Picked pick={own.kind} />
				);
			default:
				return null;
		}
	}
	if (asked.kind === "view" && asked.shown.entry.view === view) {
		return <HostedShown target={target} shown={asked.shown} piece={piece} onPiece={onPiece} />;
	}
	return <Picked pick={asked.kind === "view" ? "denied" : asked.kind} />;
}

/** What shows when no view of the asked id is offered: nothing while loading, else the neutral states. */
function Picked({ pick }: { readonly pick: "loading" | "denied" | "settings" | "none" }) {
	if (pick === "loading") return null;
	return pick === "none" ? <NoView /> : <NotAvailable />;
}

/** The view `shown` of `target`, with its route over `piece`. */
export function HostedShown({
	target,
	shown,
	piece,
	onPiece,
}: {
	readonly target: Target;
	readonly shown: Shown;
	readonly piece: readonly string[];
	readonly onPiece: OnPiece;
}) {
	const route = useHostedRoute(shown.entry.route, piece, onPiece);
	switch (shown.of) {
		case "workspace":
			return <shown.entry.View workspace={target.workspace} route={route} />;
		case "thing":
			return target.kind === "thing" ? (
				<shown.entry.View workspace={target.workspace} thing={target.thing} route={route} />
			) : null;
		case "person":
			return target.kind === "person" ? (
				<shown.entry.View workspace={target.workspace} person={target.person} route={route} />
			) : null;
		case "group":
			return target.kind === "group" ? (
				<shown.entry.View workspace={target.workspace} group={target.group} route={route} />
			) : null;
	}
}
