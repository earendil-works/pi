// `HostedView` (the token is `/v1/web`'s, `contract.web.ts`): a registered view of a target shown as a hosted part
// (target §21): an app's pane, a session's pane. Without a view id it draws what the view order picks there
// (`useViewOrder` with `where: "tab"`): the view, the generic Settings face (a workspace's or a thing's), or "Not
// available", or the failure's words; with one (its host resolved it), the id is checked once more against what this
// reader is offered, so a view not installed, not offered here or never nesting shows "Not available", naming nothing.
// A hosted view never applies an app: apps draw the page's main area only. The view gets its route over the piece
// (`useHostedRoute`). It renders inside the current `ViewHostProvider`, so a hosted part's `useLinks().open` reaches
// the nearest host, and inside `InHostedView`, so what belongs to the page's top view alone (the top bar's slot) knows
// it is not. Each view is keyed by its target: a host showing another target remounts the view, so a draft, a selection
// or an error of one target never shows for the next (the page's own view and every hosted pane alike).

import type { OnPiece, Target } from "@earendil-works/p4/v1/web";
// Through `/v1/web`, not by path: the page's one context, which the top bar's slot reads.
import { Settings, useHostedRoute } from "@earendil-works/p4/v1/web";
import { type HostedViewProps, InHostedView, type Shown, targetKey, useViewOrder } from "@earendil-works/p4/v1/web/kit";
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
	const picked = useViewOrder(target, { where: "tab", asked: view });
	if (picked.kind === "view" && (view === undefined || picked.shown.entry.id === view)) {
		return <HostedShown target={target} shown={picked.shown} piece={piece} onPiece={onPiece} />;
	}
	// No view to show (none of the asked id offered): nothing while loading, the failure's words, the Settings face
	// where the order ends there and no id was asked, else the neutral states.
	switch (picked.kind) {
		case "loading":
			return null;
		case "failed":
			return <ErrorLine text={picked.error} />;
		case "settings":
			// Keyed by its target, as a view is: a replaced Settings face's state never shows for the next target.
			return view === undefined && (target.kind === "workspace" || target.kind === "thing") ? (
				<Settings key={targetKey(target)} target={target} />
			) : (
				<NotAvailable />
			);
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
