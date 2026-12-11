// A kind's own parts embedded where another view shows them (target §18): `ThingPart`, a thing's Settings part or one
// of its kind's views, and `KindMake`, a thing kind's or a workspace kind's make form. Plain components, not
// replaceable tokens: each renders what the kind's own plugin registered on the page (`thingPage`, `workspacePage`),
// so there is nothing to replace. `ThingPart` finds the thing's kind from where it sits (`useLocate`: one keyed live
// read), never from the caller; a `kind` given only types `part` by the kind's declared views. An embedded view isn't
// hosted by the address: it keeps its piece in the part's own state (its navigation is no Back step). Base bundle
// (through `/v1/web`): no JSX here.

import type { KindName, ThingId, WorkspaceId } from "@earendil-works/p4/v1";
import { useRegistry } from "@earendil-works/p4/v1/web";
import { createElement, type ReactNode, useState } from "react";
import type { MakeProps } from "./hooks.ts";
import { useHostedRoute } from "./hosted-route.ts";
import type { AnyKind } from "./kind.ts";
import { useLocate } from "./lists-page.ts";
import { type HostedThingProps, ThingPages, type ViewIdsOf, WorkspacePages } from "./thing-page.ts";
import type { HostedEntry } from "./views.ts";

/** What `ThingPart` takes: the thing as seen from `workspace`, and its part, typed by `kind` when one is given. */
export type ThingPartProps<K extends AnyKind = AnyKind> = {
	readonly kind?: K;
	readonly workspace: WorkspaceId;
	readonly thing: ThingId;
	/** `"Settings"`, its `"Status"` line, or one of the kind's view ids. */
	readonly part: "Settings" | "Status" | ViewIdsOf<K>[number];
	/** The Settings part shows its values and offers no write (a level's settings screen showing a thing from above). */
	readonly readOnly?: boolean;
};

/**
 * Thing `thing`'s part `part`, as its kind's plugin draws it, held as the person (its Settings part told `readOnly`):
 * nothing while it loads, for a thing not let in (a bare row) or not available here, and for a part the kind doesn't
 * have.
 */
export function ThingPart<K extends AnyKind>({ workspace, thing, part, readOnly }: ThingPartProps<K>): ReactNode {
	const located = useLocate({ workspace, thing });
	const pages = useRegistry(ThingPages);
	if (located.kind !== "ready" || located.placement === "people" || located.placement === "workspace") return null;
	if (!located.row.letIn) return null;
	const entry = pages?.get(located.row.kind)?.value;
	if (part === "Settings" || part === "Status") {
		const Part = part === "Settings" ? entry?.Settings : entry?.Status;
		return Part === undefined ? null : createElement(Part, { workspace, thing, readOnly: readOnly === true });
	}
	const view = entry?.views.find((candidate) => candidate.view === part);
	return view === undefined ? null : createElement(EmbeddedView, { view, workspace, thing });
}

/** A kind's view embedded in a part: its piece lives in this component's state, starting at the view's start. */
function EmbeddedView({
	view,
	workspace,
	thing,
}: {
	readonly view: HostedEntry<HostedThingProps>;
	readonly workspace: WorkspaceId;
	readonly thing: ThingId;
}): ReactNode {
	const [piece, setPiece] = useState<readonly string[]>([]);
	const route = useHostedRoute(view.route, piece, setPiece);
	return createElement(view.View, { workspace, thing, route });
}

/** What `KindMake` takes: where the make is, the kind's name (a thing kind or a workspace kind), and the step's end. */
export type KindMakeProps = MakeProps<unknown> & { readonly kind: KindName };

/** The make form of `kind` as its plugin registered it; nothing for a kind without one (it asks only a name). */
export function KindMake({ kind, ...props }: KindMakeProps): ReactNode {
	const things = useRegistry(ThingPages);
	const workspaces = useRegistry(WorkspacePages);
	const Make = things?.get(kind)?.value.Make ?? workspaces?.get(kind)?.value.Make;
	return Make === undefined ? null : createElement(Make, props);
}
