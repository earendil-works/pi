// `HostedView` (the token is `/v1/web`'s, `contract.web.ts`): a registered view of a target shown as a hosted part
// (target §21): an app's pane, a session's pane. Its host resolved the view id (by the view
// order where it resolves, `useViewOrder` with `where: "tab"`); here it is checked once more against what this reader
// is offered, so a view not installed, not offered here or never nesting shows "Not available", naming nothing. A
// hosted view never applies an app: apps draw the page's main area only. The view gets its route over the piece
// (`useHostedRoute`). It renders inside the current `ViewHostProvider`, so a hosted part's `useLinks().open` reaches the
// nearest host, and inside `InHostedView`, so what belongs to the page's top view alone (the top bar's slot) knows it
// is not. Each view is keyed by its target: a host showing another target remounts the view, so a draft, a selection
// or an error of one target never shows for the next (the page's own view and every hosted pane alike).

import type { OnPiece, Target } from "@earendil-works/p4/v1/web";
// Through `/v1/web`, not by path: the page's one context, which the top bar's slot reads.
import { useHostedRoute, useViewOrder } from "@earendil-works/p4/v1/web";
import { type HostedViewProps, InHostedView, type Shown, targetKey } from "@earendil-works/p4/v1/web/kit";
import { ErrorLine } from "./error-line.tsx";
import { NotAvailable, NoView } from "./not-available.tsx";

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
	const asked = useViewOrder(target, { where: "tab", asked: view });
	if (asked.kind === "view" && asked.shown.entry.id === view) {
		return <HostedShown target={target} shown={asked.shown} piece={piece} onPiece={onPiece} />;
	}
	// No view of the asked id offered: nothing while loading, the failure's words, else the neutral states.
	switch (asked.kind) {
		case "loading":
			return null;
		case "failed":
			return <ErrorLine text={asked.error} />;
		case "none":
			return <NoView />;
		default:
			return <NotAvailable />;
	}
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
	// Keyed by the target: another target is another mount, so no state of the view's carries over to it.
	const key = targetKey(target);
	switch (shown.kind) {
		case "workspace":
			return <shown.entry.component key={key} workspace={target.workspace} route={route} />;
		case "thing":
			return target.kind === "thing" ? (
				<shown.entry.component key={key} workspace={target.workspace} thing={target.thing} route={route} />
			) : null;
		case "person":
			return target.kind === "person" ? (
				<shown.entry.component key={key} workspace={target.workspace} person={target.person} route={route} />
			) : null;
		case "group":
			return target.kind === "group" ? (
				<shown.entry.component key={key} workspace={target.workspace} group={target.group} route={route} />
			) : null;
	}
}
