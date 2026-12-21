// `HostedView` (the token is `/v1/web`'s): a registered view of a target shown as a hosted part (target §21).
// A view id its host resolved is checked once more against what this reader is offered: one not installed, not
// offered here or never nesting shows "Not available", naming nothing. A hosted view never applies an app: apps draw
// the page's main area only. Each view is keyed by its target, so a draft, a selection or an error of one target never
// shows for the next.

import type { OnPiece, Target } from "@earendil-works/pi-roam/v1/web";
// Through `/v1/web`, not by path: the page's one context, which the title bar's items read.
import { Settings, useHostedRoute } from "@earendil-works/pi-roam/v1/web";
import {
	type HostedViewProps,
	InHostedView,
	NamedCommandScope,
	type Shown,
	targetKey,
	useViewOrder,
} from "@earendil-works/pi-roam/v1/web/kit";
import { ErrorLine } from "./error-line.tsx";
import { NotAvailable, NoView } from "./not-available.tsx";
import { TargetCommandsView } from "./target-commands.tsx";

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

/** The view `shown` of `target`, with its route over `piece`, in a command scope of its own named by the view. */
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
	// Keyed by the target: another target is another mount, so no state of the view's carries over to it, and another
	// command scope, so no handler of the view's either.
	const key = targetKey(target);
	return (
		<NamedCommandScope key={key} name={`view ${shown.entry.id}`}>
			<ShownView target={target} shown={shown} route={route} />
			<TargetCommandsView target={target} />
		</NamedCommandScope>
	);
}

/** The view `shown` of `target`, given its route. */
function ShownView({
	target,
	shown,
	route,
}: {
	readonly target: Target;
	readonly shown: Shown;
	readonly route: ReturnType<typeof useHostedRoute>;
}) {
	switch (shown.kind) {
		case "workspace":
			return <shown.entry.component workspace={target.workspace} route={route} />;
		case "thing":
			return target.kind === "thing" ? (
				<shown.entry.component workspace={target.workspace} thing={target.thing} route={route} />
			) : null;
		case "person":
			return target.kind === "person" ? (
				<shown.entry.component workspace={target.workspace} person={target.person} route={route} />
			) : null;
		case "group":
			return target.kind === "group" ? (
				<shown.entry.component workspace={target.workspace} group={target.group} route={route} />
			) : null;
	}
}
