// The offers at a place on the page ("+ New", target §18): what `makes` offers the reader there as `Offer`s (each kind
// with its plugin, interface and title as its plugin registered them on the page), narrowed to a kind or an
// interface, and for an `override` kind the thing it would override (`overrideStateOf` over the place's things list:
// the list is held only while `makes` holds an override kind, so a place without one pays nothing more). Shared by the
// add sheet's list and step; a kind's title as the page names it (its icon: `names.ts`).

import { type KindName, NO_KIND, ThingKindsView, ThingsList, type WorkspaceId } from "@earendil-works/p4/v1";
import {
	type ListKind,
	MakeElsewhere,
	type MakeElsewhereEntry,
	ThingPages,
	useHeld,
	useMessageText,
	useRegistry,
	useWatch,
	useWorkspace,
	WorkspacePages,
} from "@earendil-works/p4/v1/web";
import { type ReactNode, useCallback } from "react";
import { type Above, type Offer, offersFrom } from "./add-offers.ts";

/**
 * Hands `children` the offers at `workspace` narrowed to `kind` (`undefined` while `makes`, the kinds view, the page
 * registries, `MakeElsewhere` included, or, with an override kind in `makes`, the place's things list load: an override
 * kind is offered only once its one from above is known, and left out where the list is refused or denied; a transient
 * failure still loads), and `MakeElsewhere`'s kinds (a pick of one goes there). The list is held only while `makes`
 * offers an override kind. One component whatever `makes` says: a place whose last override kind left `makes` (another page made
 * the one there) keeps the sheet below it as it was, its chosen kind, draft and refusal included.
 */
export function OffersHold({
	workspace,
	kind,
	children,
}: {
	readonly workspace: WorkspaceId;
	readonly kind: ListKind | undefined;
	readonly children: (
		offers: readonly Offer[] | undefined,
		elsewhere: ReadonlyMap<KindName, MakeElsewhereEntry> | undefined,
	) => ReactNode;
}): ReactNode {
	const held = useWorkspace(workspace, NO_READ);
	const makes = useWatch(held.kind === "ready" ? held.held.can.present?.makes : undefined);
	const view = useHeld(ThingKindsView, {}, KINDS);
	const kinds = view.kind === "ready" ? view.held.data.kinds : undefined;
	const workspaceKinds = view.kind === "ready" ? view.held.data.workspaceKinds : undefined;
	const things = useRegistry(ThingPages);
	const workspaces = useRegistry(WorkspacePages);
	// Read with the page registries, the offers loading until it is known: a pick never reaches a make step meant to go
	// elsewhere.
	const elsewhere = useRegistry(MakeElsewhere);
	const titleOf = useKindTitle();
	const overriding = makes?.some((name) => kinds?.[name]?.override === true) === true;
	// A transient failure (a link blip) still loads: the list stays as it was, never "unknown" for a moment.
	const listed = useHeld(ThingsList, overriding ? { workspace, kind: NO_KIND, from: "" } : undefined, LIST);
	const list = listed.kind === "ready" ? listed.held.data.list : undefined;
	const above: Above | undefined = !overriding
		? NONE_ABOVE
		: listed.kind === "failed" || listed.kind === "unavailable"
			? UNKNOWN_ABOVE
			: list === undefined
				? undefined
				: { kind: "rows", rows: list.rows };
	// The titles wait for the page registries: a make's default name is the kind's title, never its id.
	if (makes === undefined || kinds === undefined || workspaceKinds === undefined || above === undefined)
		return children(undefined, elsewhere);
	if (things === undefined || workspaces === undefined || elsewhere === undefined)
		return children(undefined, elsewhere);
	return children(offersFrom(makes, { kinds, workspaceKinds }, kind?.name, above, titleOf), elsewhere);
}

/** The things list, read by the hold so its first answer carries it. */
const LIST = ["list"] as const;

/** What the offers read of the kinds' data. */
const KINDS = ["kinds", "workspaceKinds"] as const;

/** A hold reading no member: `makes` is the Present tick's, watched through it. */
const NO_READ = [] as const;

const NONE_ABOVE: Above = { kind: "rows", rows: [] };

const UNKNOWN_ABOVE: Above = { kind: "unknown" };

/** An offer's label: its title, "<Kind> · Override here" where one from above applies here. */
export function offerLabel(offer: Offer, t: (key: "overrideOffer", title: string) => string): string {
	return offer.overriding ? t("overrideOffer", offer.title) : offer.title;
}

/**
 * A kind's title (a thing kind's or a workspace kind's) in the reader's language; its name while none is registered.
 * The same function until the pages or the language change.
 */
function useKindTitle(): (kind: KindName) => string {
	const things = useRegistry(ThingPages);
	const workspaces = useRegistry(WorkspacePages);
	const text = useMessageText();
	return useCallback(
		(kind: KindName) => {
			const title = things?.get(kind)?.value.title ?? workspaces?.get(kind)?.value.title;
			return title === undefined ? kind : text(title);
		},
		[things, workspaces, text],
	);
}
