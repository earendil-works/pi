// The offers at a place on the page ("+ New", target §18): what `makes` offers the reader there, as `Offer`s.
// The place's things list is held only while `makes` holds an `override` kind: a place without one pays nothing more.

import { type KindName, NO_KIND, ThingKindsView, ThingsList, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	MakeElsewhere,
	useHeld,
	useMessageText,
	useRegistry,
	useWatch,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { type ListKind, type MakeElsewhereEntry, ThingPages, WorkspacePages } from "@earendil-works/pi-roam/v1/web/kit";
import { type ReactNode, useCallback } from "react";
import { type Above, type Offer, offersFrom } from "./add-offers.ts";
import { ErrorLine } from "./error-line.tsx";

/**
 * Hands `children` the offers at `workspace` narrowed to `kind` (`undefined` while `makes`, the kinds view, the page
 * registries, `MakeElsewhere` included, or, with an override kind in `makes`, the place's things list load: an override
 * kind is offered only once its one from above is known, and left out where the list is refused or denied; a transient
 * failure still loads), `MakeElsewhere`'s kinds (a pick of one goes there), and the offers planned: those, or while
 * only the things list loads, the offers with nothing from above (what the sheet asks of each row at once). The list is
 * held only while `makes` offers an override kind. One component whatever `makes` says: a place whose last override
 * kind left `makes` (another page made the one there) keeps the sheet below it as it was, its chosen kind, draft and
 * refusal included.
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
		planned: readonly Offer[] | undefined,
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
	const text = useMessageText();
	// A kind's title (a thing kind's or a workspace kind's) in the reader's language; its name while none is
	// registered.
	const titleOf = useCallback(
		(name: KindName) => {
			const title = things?.get(name)?.value.title ?? workspaces?.get(name)?.value.title;
			return title === undefined ? name : text(title);
		},
		[things, workspaces, text],
	);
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
	// What it can't read says why, never loads forever; a place the reader isn't present at offers nothing.
	if (held.kind === "failed") return <ErrorLine text={held.error} />;
	if (view.kind === "failed") return <ErrorLine text={view.error} />;
	if (held.kind === "unavailable") return children(NOTHING, elsewhere, NOTHING);
	// The titles wait for the page registries: a make's default name is the kind's title, never its id.
	if (makes === undefined || kinds === undefined || workspaceKinds === undefined)
		return children(undefined, elsewhere, undefined);
	if (things === undefined || workspaces === undefined || elsewhere === undefined)
		return children(undefined, elsewhere, undefined);
	const known = { kinds, workspaceKinds };
	// While the things list loads, the offers as they stand with nothing from above: what the sheet holds for its rows
	// at once, in the wave the list goes in (an override kind's row may then say "Override here" instead).
	if (above === undefined)
		return children(undefined, elsewhere, offersFrom(makes, known, kind?.name, NONE_ABOVE, titleOf));
	const offers = offersFrom(makes, known, kind?.name, above, titleOf);
	return children(offers, elsewhere, offers);
}

/** The things list, read by the hold so its first answer carries it. */
const LIST = ["list"] as const;

/** What the offers read of the kinds' data. */
const KINDS = ["kinds", "workspaceKinds"] as const;

/** A hold reading no member: `makes` is the Present tick's, watched through it. */
const NO_READ = [] as const;

/** No offers: the place isn't the reader's to make in. */
const NOTHING: readonly Offer[] = [];

const NONE_ABOVE: Above = { kind: "rows", rows: [] };

const UNKNOWN_ABOVE: Above = { kind: "unknown" };
