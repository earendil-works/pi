// The offers at a place on the page ("+ New", target §18): what `makes` offers the reader there as `Offer`s (each kind
// with its plugin, interface and title as its plugin registered them on the page), narrowed to a kind or an
// interface, and for an `override` kind the thing it would override (`overrideStateOf` over the place's things list:
// the list is held only while `makes` holds an override kind, so a place without one pays nothing more). Shared by the
// add sheet and `NewButton`'s menu; a kind's title and icon as the page names them.

import type { KindName, ThingListRow, WorkspaceId } from "@earendil-works/p4/v1";
import {
	DescriptionIcon,
	type ListKind,
	useHeld,
	useMessageText,
	useRegistry,
	useThings,
	useWatch,
	useWorkspace,
} from "@earendil-works/p4/v1/web";
import type { ComponentType, ReactNode } from "react";
import { type Offer, offersFrom } from "./add-offers.ts";
import { ThingKindsView } from "./kinds-view.ts";
import { ThingPages, WorkspacePages } from "./thing-page.ts";

/**
 * Hands `children` the offers at `workspace` narrowed to `kind` (`undefined` while `makes` or the kinds view loads),
 * holding the place's things list only while `makes` offers an override kind.
 */
export function OffersHold({
	workspace,
	kind,
	children,
}: {
	readonly workspace: WorkspaceId;
	readonly kind: ListKind | undefined;
	readonly children: (offers: readonly Offer[] | undefined) => ReactNode;
}): ReactNode {
	const held = useWorkspace(workspace);
	const makes = useWatch(held.kind === "ready" ? held.ref.makes : undefined);
	const kinds = useWatch(useHeld(ThingKindsView, {})?.kinds);
	const overriding = makes?.some((name) => kinds?.[name]?.override === true) === true;
	return overriding ? (
		<WithRows workspace={workspace}>
			{(rows) => (
				<Offers kind={kind} makes={makes} rows={rows}>
					{children}
				</Offers>
			)}
		</WithRows>
	) : (
		<Offers kind={kind} makes={makes} rows={NO_ROWS}>
			{children}
		</Offers>
	);
}

const NO_ROWS: readonly ThingListRow[] = [];

/** The place's things list (none while it loads) for `children`. */
function WithRows({
	workspace,
	children,
}: {
	readonly workspace: WorkspaceId;
	readonly children: (rows: readonly ThingListRow[]) => ReactNode;
}): ReactNode {
	const listed = useThings(workspace);
	return children(listed.kind === "ready" ? listed.rows : NO_ROWS);
}

/** `makes` (`undefined` while it loads) as offers narrowed to `kind`, at the place `rows` list (`offersFrom`). */
function Offers({
	makes,
	kind,
	rows,
	children,
}: {
	readonly makes: readonly KindName[] | undefined;
	readonly kind: ListKind | undefined;
	readonly rows: readonly ThingListRow[];
	readonly children: (offers: readonly Offer[] | undefined) => ReactNode;
}): ReactNode {
	const view = useHeld(ThingKindsView, {});
	const kinds = useWatch(view?.kinds);
	const workspaceKinds = useWatch(view?.workspaceKinds);
	const titleOf = useKindTitle();
	if (makes === undefined || kinds === undefined || workspaceKinds === undefined) return children(undefined);
	return children(offersFrom(makes, { kinds, workspaceKinds }, kind?.name, rows, titleOf));
}

/** A kind's title (a thing kind's or a workspace kind's) in the reader's language; its name while none is registered. */
export function useKindTitle(): (kind: KindName) => string {
	const things = useRegistry(ThingPages);
	const workspaces = useRegistry(WorkspacePages);
	const text = useMessageText();
	return (kind) => {
		const title = things?.get(kind)?.value.title ?? workspaces?.get(kind)?.value.title;
		return title === undefined ? kind : text(title);
	};
}

/** A kind's icon (a thing kind's or a workspace kind's), a page's default while none is registered. */
export function useKindIcon(): (kind: KindName) => ComponentType {
	const things = useRegistry(ThingPages);
	const workspaces = useRegistry(WorkspacePages);
	return (kind) => things?.get(kind)?.value.Icon ?? workspaces?.get(kind)?.value.Icon ?? DescriptionIcon;
}
