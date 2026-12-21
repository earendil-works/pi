// `ThingItem`'s implementation: a thing a tool call made or acted on as an item card (Elanor's `FileCard`, as the Files
// panel's). The thing is named and drawn by the reader's own view of it, so a reader not let in on it sees the card's
// `unseen` title, "Not available" and no Open. Without a session area, the name and Open are links, so it opens as the
// person likes. The thing is located as the reader: where it lives, and from the session only where that refuses (a
// guest of the session sees a thing coming down to it).

import { FileCard, IconButton, Tooltip } from "@earendil-works/elanor-react";
import type { KindName, ManagedRow, ThingId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ThingPlace } from "@earendil-works/pi-roam/v1";
import {
	ErrorLine,
	type Hold,
	locatedThing,
	navigate,
	OpenInFullIcon,
	useHeld,
	useKindIcon,
	useLinks,
	useLocate,
	useMessages,
	useNames,
} from "@earendil-works/pi-roam/v1/web";
import { type ThingItemProps, useSessionSide } from "./contract.web.ts";
import { messages } from "./messages.ts";
import styles from "./thing-item.module.css";

/**
 * The thing as the reader sees it where it lives (`ThingPlace`, then their `Locate` there giving a usable row: let in,
 * not hidden, `usable`); only where that refuses, from the session (a guest of the session sees a thing coming down to
 * it, though they have no role where it lives), where a usable row must let them in too. Open goes to it where it was
 * seen. The session's area places a thing by the same rule (`plugins/coding/thing-place.ts`).
 */
export function ThingItemPart({ session, thing, said, unseen }: ThingItemProps) {
	const place = useHeld(ThingPlace, { thing }, PLACE);
	// The frame that denies carries no place (`""`): never asked as one.
	const home = place.kind === "ready" && place.held.data.workspace !== "" ? place.held.data.workspace : undefined;
	const fromHome = useLocate(home === undefined ? undefined : { kind: "thing", workspace: home, thing });
	// The session is asked only once the thing's home settled without a usable row.
	const refused =
		place.kind === "unavailable" ||
		(place.kind === "ready" &&
			(home === undefined ||
				(fromHome.kind !== "loading" && fromHome.kind !== "failed" && !usable(locatedThing(fromHome)))));
	const fromSession = useLocate(refused ? { kind: "thing", workspace: session, thing } : undefined);
	const seen = seenFrom(place, home, fromHome, session, fromSession);
	switch (seen.kind) {
		case "loading":
			return null;
		case "unavailable":
			return <NotAvailable unseen={unseen} />;
		case "failed":
			return <ErrorLine text={seen.error} />;
		case "ready":
			return (
				<Line kind={seen.row.kind} name={seen.row.name} said={said} target={{ workspace: seen.workspace, thing }} />
			);
	}
}

/** The answer of a `Locate` (`useLocate`'s). */
type Located = ReturnType<typeof useLocate>;

/** Where the reader sees the thing from, and its row there; or why not (unavailable, or its `Locate` failed). */
type Seen =
	| { readonly kind: "loading" }
	| { readonly kind: "unavailable" }
	| { readonly kind: "failed"; readonly error: string }
	| { readonly kind: "ready"; readonly workspace: WorkspaceId; readonly row: ManagedRow };

/**
 * Where the reader sees the thing from, in order: its home's usable row (`place`'s hold; `home`, none for a denial;
 * `fromHome`), else the session's (`fromSession`), asked only for a refusal or an unusable row; a failure at home is
 * the answer, with its words; loading while a step it needs is.
 */
function seenFrom(
	place: Hold<typeof ThingPlace, typeof PLACE>,
	home: WorkspaceId | undefined,
	fromHome: Located,
	session: WorkspaceId,
	fromSession: Located,
): Seen {
	if (place.kind === "loading") return LOADING;
	if (place.kind === "failed") return place;
	if (home !== undefined) {
		if (fromHome.kind === "loading") return LOADING;
		if (fromHome.kind === "failed") return fromHome;
		const homeRow = locatedThing(fromHome);
		if (usable(homeRow)) return { kind: "ready", workspace: home, row: homeRow };
	}
	if (fromSession.kind === "loading") return LOADING;
	if (fromSession.kind === "failed") return fromSession;
	const sessionRow = locatedThing(fromSession);
	return usable(sessionRow) ? { kind: "ready", workspace: session, row: sessionRow } : UNAVAILABLE;
}

const LOADING: Seen = { kind: "loading" };

const UNAVAILABLE: Seen = { kind: "unavailable" };

/**
 * Whether `row` lets the reader open the thing where it was located: they are let in on it there and it isn't hidden
 * there (a hidden row says what a Hide holder would get were it shown, not what is there: `override-state.ts`'s rule).
 */
function usable(row: ManagedRow | undefined): row is ManagedRow {
	return row?.letIn === true && !row.hidden;
}

/** What `Located` reads of the thing's place: where it lives. */
const PLACE = ["workspace"] as const;

/**
 * A thing as an item card (Elanor's `FileCard`, as the Files panel's): the kind's icon, the thing's name (its press
 * opens it), what the call did (`said`) and Open: in the session area around the transcript where there is one, else
 * links to the thing.
 */
function Line({
	name,
	kind,
	said,
	target,
}: {
	readonly name: string;
	readonly kind: KindName;
	readonly said: string;
	readonly target: { readonly workspace: WorkspaceId; readonly thing: ThingId };
}) {
	const { t } = useMessages(messages);
	const title = useNames().thing(kind, name);
	const label = t("itemOpen", title);
	const Icon = useKindIcon()(kind);
	const side = useSessionSide();
	const links = useLinks();
	const href = side === undefined ? links.href({ kind: "thing", ...target }) : undefined;
	const open = () => side?.open(target.thing);
	return (
		<FileCard.Root className={styles.card} data-things-shown={target.thing}>
			<FileCard.Icon>
				<Icon />
			</FileCard.Icon>
			<FileCard.Title
				render={
					href === undefined ? (
						<button onClick={open} type="button" />
					) : (
						// biome-ignore lint/a11y/useAnchorContent: Elanor's FileCard.Title renders the thing's name inside it.
						<a href={href} />
					)
				}
			>
				{title}
			</FileCard.Title>
			<FileCard.Description>{said}</FileCard.Description>
			<FileCard.Actions>
				<Tooltip.Root>
					<Tooltip.Trigger
						render={
							<IconButton
								aria-label={label}
								data-things-shown-open=""
								hierarchy="tertiary"
								onClick={href === undefined ? open : () => navigate(href)}
							>
								<OpenInFullIcon />
							</IconButton>
						}
					/>
					<Tooltip.Portal>
						<Tooltip.Positioner>
							<Tooltip.Popup>{label}</Tooltip.Popup>
						</Tooltip.Positioner>
					</Tooltip.Portal>
				</Tooltip.Root>
			</FileCard.Actions>
		</FileCard.Root>
	);
}

/** "Showed something · Not available": the reader isn't let in on the thing (its card, nothing to open). */
function NotAvailable({ unseen }: { readonly unseen: string }) {
	const { t } = useMessages(messages);
	return (
		<FileCard.Root className={styles.card} data-things-shown-unavailable="">
			<FileCard.Title>{unseen}</FileCard.Title>
			<FileCard.Description>{t("itemNotAvailable")}</FileCard.Description>
		</FileCard.Root>
	);
}
