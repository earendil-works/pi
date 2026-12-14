// The agents' `open` tool's card (ERNDL-1314; target §18, "Tool cards"): an item card (Elanor's `FileCard`, Max's
// spec, as the Files panel's): the kind's icon, "Release checklist", "shown to Anna", Open; the thing named
// and drawn by the reader's own view of it (`Locate`), so a reader not let in on it sees "Showed something", "Not
// available" and no Open. `standalone`: a script's call shows as a row of its own after the script, so a script's
// several shown things are a list of such cards. Open opens the thing in the session area around the transcript
// (`useSessionSide`), focused; where there is none (the session's own view), the name and Open are links to the thing
// (`useLinks`), so it opens as the person likes (a new tab, Copy link). `arrived`: when a
// call ends while the asker's transcript is shown, the thing opens there without taking the focus; nobody else's opens
// anything.
//
// What a call says: its details while it is live (the thing and whom it was shown to: `OpenDetails`); once its script
// settled, only its arguments (`{"thing":…}`) and its turn's author (`CardCall.turn`). Either way the thing is located
// as the reader (`Located`): where it lives, and from the session only where that refuses (a guest of the session sees
// a thing coming down to it).

import { Button, ButtonLink, FileCard } from "@earendil-works/elanor-react";
import type { JsonValue, KindName, ManagedRow, ThingId, WorkspaceId } from "@earendil-works/p4/v1";
import { ThingPlace } from "@earendil-works/p4/v1";
import {
	ErrorLine,
	type Hold,
	locatedThing,
	useHeld,
	useKindIcon,
	useLinks,
	useLocate,
	useMessages,
	useNames,
} from "@earendil-works/p4/v1/web";
import { type CardCall, type ToolCard, useSessionSide } from "@earendil-works/p4/v1/web/transcript";
import { messages } from "./messages.ts";
import styles from "./open-card.module.css";
import { detailsOf, openForAsker, thingArgument } from "./open-shown.ts";

/** The `open` tool's card. */
export const OPEN_CARD: ToolCard = {
	describe: () => ({ kind: "tool", verb: messages.message("cardShowed") }),
	running: () => ({ kind: "tool", verb: messages.message("cardShowing") }),
	summary: (count) => ({ message: messages.message("cardShowedThings", count), count }),
	hasResult: (call) => (call.status === "done" ? "after" : false),
	result: ({ call }) => <Shown call={call} details={call.details} />,
	callDetail: ({ call }) => <Shown call={call} details={call.details} />,
	standalone: true,
	arrived: openForAsker,
};

/** A call's line: the thing as the reader sees it, whom it was shown to, and Open. */
function Shown({ call, details }: { readonly call: CardCall; readonly details: JsonValue | undefined }) {
	const { t } = useMessages(messages);
	const given = detailsOf(details);
	const thing = given?.thing ?? thingOf(call);
	const asker = given?.to.name ?? (call.turn?.kind === "person" ? call.turn.name : undefined);
	if (call.status !== "done" || thing === undefined) return null;
	const shown = asker === undefined ? t("cardShown") : t("cardShownTo", asker);
	return <Located session={call.session} shown={shown} thing={thing} />;
}

/**
 * The thing as the reader sees it where it lives (`ThingPlace`, then their `Locate` there giving a usable row: let in,
 * not hidden, `usable`); only where that refuses, from the session (a guest of the session sees a thing coming down to
 * it, though they have no role where it lives), where a usable row must let them in too. Open goes to it where it was
 * seen. The session's area places a thing by the same rule (`plugins/coding/thing-place.ts`).
 */
function Located({
	session,
	thing,
	shown,
}: {
	readonly session: WorkspaceId;
	readonly thing: ThingId;
	readonly shown: string;
}) {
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
			return <NotAvailable />;
		case "failed":
			return <ErrorLine text={seen.error} />;
		case "ready":
			return (
				<Line
					kind={seen.row.kind}
					name={seen.row.name}
					shown={shown}
					target={{ workspace: seen.workspace, thing }}
				/>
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
 * A shown thing as an item card (Elanor's `FileCard`, as the Files panel's): the kind's icon, the thing's name (its
 * press opens it), "shown to Anna", and Open: in the session area around the transcript where there is one, else links
 * to the thing.
 */
function Line({
	name,
	kind,
	shown,
	target,
}: {
	readonly name: string;
	readonly kind: KindName;
	readonly shown: string;
	readonly target: { readonly workspace: WorkspaceId; readonly thing: ThingId };
}) {
	const { t } = useMessages(messages);
	const names = useNames();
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
				{names.thing(kind, name)}
			</FileCard.Title>
			{/* The kind is the icon's: the name keeps the room (a phone's column is narrow). */}
			<FileCard.Description>{shown}</FileCard.Description>
			<FileCard.Actions>
				{href === undefined ? (
					<Button data-things-shown-open="" density="compact" hierarchy="secondary" onClick={open}>
						{t("cardOpen")}
					</Button>
				) : (
					<ButtonLink data-things-shown-open="" density="compact" hierarchy="secondary" href={href}>
						{t("cardOpen")}
					</ButtonLink>
				)}
			</FileCard.Actions>
		</FileCard.Root>
	);
}

/** "Showed something · Not available": the reader isn't let in on the thing (its card, nothing to open). */
function NotAvailable() {
	const { t } = useMessages(messages);
	return (
		<FileCard.Root className={styles.card} data-things-shown-unavailable="">
			<FileCard.Title>{t("cardShowedSomething")}</FileCard.Title>
			<FileCard.Description>{t("notAvailable")}</FileCard.Description>
		</FileCard.Root>
	);
}

/** The thing a call's whole arguments name; a cut text (no longer JSON, `CardArgs`) names none. */
function thingOf(call: CardCall): ThingId | undefined {
	return call.args.kind === "object" ? thingArgument(call.args.value) : undefined;
}
