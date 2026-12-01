// A kind's own parts embedded where another view shows them (target §18): `ThingPart`, a thing's Settings part or one
// of its kind's views, and `KindMake`, a thing kind's or a workspace kind's make step. Plain components, not
// replaceable tokens: each renders what the kind's own plugin registered on the page (`thingPage`, `workspacePage`),
// so there is nothing to replace. `ThingPart` finds the thing's kind from where it sits (`useLocate`: one keyed live
// read), never from the caller; a `kind` given only types `part` by the kind's declared views. Base bundle (through
// `/v1/web`): no JSX here.

import { useRegistry } from "@earendil-works/p4/v1/web";
import { createElement, type ReactNode } from "react";
import type { MakeProps } from "./hooks.ts";
import type { AnyKind } from "./kind.ts";
import { useLocate } from "./lists-page.ts";
import { ThingPages, type ViewIdsOf, WorkspacePages } from "./thing-page.ts";

/** What `ThingPart` takes: the thing as seen from `workspace`, and its part, typed by `kind` when one is given. */
export type ThingPartProps<K extends AnyKind = AnyKind> = {
	readonly kind?: K;
	readonly workspace: string;
	readonly thing: string;
	/** `"Settings"`, or one of the kind's view ids. */
	readonly part: "Settings" | ViewIdsOf<K>[number];
};

/**
 * Thing `thing`'s part `part`, as its kind's plugin draws it, held as the person: nothing while it loads, for a thing
 * not let in (a bare row) or not available here, and for a part the kind doesn't have.
 */
export function ThingPart<K extends AnyKind>({ workspace, thing, part }: ThingPartProps<K>): ReactNode {
	const located = useLocate({ workspace, thing });
	const pages = useRegistry(ThingPages);
	if (located.kind !== "ready" || located.placement === "people" || located.placement === "workspace") return null;
	if (!located.row.letIn) return null;
	const entry = pages?.get(located.row.kind)?.value;
	const Part = part === "Settings" ? entry?.Settings : entry?.views.find(({ view }) => view === part)?.View;
	return Part === undefined ? null : createElement(Part, { workspace, thing });
}

/** What `KindMake` takes: where the make is, the kind's name (a thing kind or a workspace kind), and the step's end. */
export type KindMakeProps = MakeProps<unknown> & { readonly kind: string };

/** The make step of `kind` as its plugin registered it; nothing for a kind without one (it asks only a name). */
export function KindMake({ kind, workspace, onReady }: KindMakeProps): ReactNode {
	const things = useRegistry(ThingPages);
	const workspaces = useRegistry(WorkspacePages);
	const Make = things?.get(kind)?.value.Make ?? workspaces?.get(kind)?.value.Make;
	return Make === undefined ? null : createElement(Make, { workspace, onReady });
}
