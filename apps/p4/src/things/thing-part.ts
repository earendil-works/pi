// A kind's own parts embedded where another view shows them (target §18): `ThingPart`, a thing's Settings part or one
// of its kind's views, and `KindMake`, a thing kind's or a workspace kind's make form. Plain components, not
// replaceable tokens: each renders what the kind's own plugin registered on the page (`thingPage`, `workspacePage`),
// so there is nothing to replace. `ThingPart` finds the thing's kind from where it sits (`useLocate`: one keyed live
// read), never from the caller; a part the kind's page doesn't register renders nothing. An embedded view isn't
// hosted by the address: it keeps its piece in the part's own state (its navigation is no Back step). The part is
// keyed by the thing (and a view by its id too): another thing is another mount, its piece starting anew. Base bundle
// (through `/v1/web`): no JSX here.

import type { KindName, ThingId, WorkspaceId } from "@earendil-works/p4/v1";
import { useRegistry } from "@earendil-works/p4/v1/web";
import { createElement, type ReactNode, useState } from "react";
import type { MakeProps } from "./hooks.ts";
import { useHostedRoute } from "./hosted-route.ts";
import { useLocate } from "./lists-page.ts";
import { locatedThing } from "./locate.ts";
import { targetKey } from "./target-key.ts";
import { type HostedThingProps, ThingPages, WorkspacePages } from "./thing-page.ts";
import type { HostedEntry } from "./views.ts";

/** What `ThingPart` takes: the thing as seen from `workspace`, and its part. */
export type ThingPartProps = {
	readonly workspace: WorkspaceId;
	readonly thing: ThingId;
	/** `"Settings"`, its `"Status"` line, or the id of a view its kind's page registers. */
	readonly part: "Settings" | "Status" | string;
	/** The Settings part shows its values and offers no write (a level's settings screen showing a thing from above). */
	readonly readOnly?: boolean;
};

/**
 * Thing `thing`'s part `part`, as its kind's plugin draws it, held as the person (its Settings part told `readOnly`):
 * nothing while it loads, for a thing not let in (a bare row) or not available here, and for a part the kind doesn't
 * have.
 */
export function ThingPart({ workspace, thing, part, readOnly }: ThingPartProps): ReactNode {
	const located = useLocate({ kind: "thing", workspace, thing });
	const pages = useRegistry(ThingPages);
	const row = locatedThing(located);
	if (row === undefined || !row.letIn) return null;
	const entry = pages?.get(row.kind)?.value;
	if (part === "Settings" || part === "Status") {
		const Part = part === "Settings" ? entry?.settings : entry?.status;
		// Keyed by the thing: another thing is another mount, so no state of the part's reaches it.
		return Part === undefined
			? null
			: createElement(Part, {
					key: targetKey({ kind: "thing", workspace, thing }),
					workspace,
					thing,
					readOnly: readOnly === true,
				});
	}
	const view = entry?.views.find((candidate) => candidate.id === part);
	// Keyed by the thing and the view: the embedding owns the view's piece, which starts anew for another of either.
	return view === undefined
		? null
		: createElement(EmbeddedView, {
				key: `${targetKey({ kind: "thing", workspace, thing })}/${view.id}`,
				view,
				workspace,
				thing,
			});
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
	return createElement(view.component, { workspace, thing, route });
}

/** What `KindMake` takes: where the make is, the kind's name (a thing kind or a workspace kind), and the step's end. */
export type KindMakeProps = MakeProps<unknown> & { readonly kind: KindName };

/** The make form of `kind` as its plugin registered it; nothing for a kind without one (it asks only a name). */
export function KindMake({ kind, ...props }: KindMakeProps): ReactNode {
	const things = useRegistry(ThingPages);
	const workspaces = useRegistry(WorkspacePages);
	const Make = things?.get(kind)?.value.make ?? workspaces?.get(kind)?.value.make;
	return Make === undefined ? null : createElement(Make, props);
}
