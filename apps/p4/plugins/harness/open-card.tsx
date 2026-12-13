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
// What a call says: its details while it is live (the thing, where it lives, whom it was shown to: `OpenDetails`);
// once its script settled, only its arguments (`{"thing":…}`) and its turn's author (`CardCall.turn`), so the place is
// looked up as the reader (from the session, else the thing's own place).

import { Button, ButtonLink, FileCard } from "@earendil-works/elanor-react";
import type { JsonObject, JsonValue, KindName, ThingId, WorkspaceId } from "@earendil-works/p4/v1";
import { ThingPlace } from "@earendil-works/p4/v1";
import {
	locatedThing,
	useHeld,
	useKindIcon,
	useLinks,
	useLocate,
	useMessages,
	useNames,
} from "@earendil-works/p4/v1/web";
import { PANE_OPENS } from "@earendil-works/p4/v1/web/layout";
import { type CardCall, type ToolCard, useSessionSide } from "@earendil-works/p4/v1/web/transcript";
import { messages } from "./messages.ts";
import styles from "./open-card.module.css";
import { detailsOf, openForAsker, thingArgument } from "./open-shown.ts";

/** The `open` tool's card. */
export const OPEN_CARD: ToolCard = {
	describe: () => ({ label: { kind: "tool", verb: messages.message("cardShowed") } }),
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
	return <Located session={call.session} shown={shown} thing={thing} workspace={given?.workspace} />;
}

/** The thing located as the reader: at `workspace` when the call said, else from the session, else at its place. */
function Located({
	session,
	workspace,
	thing,
	shown,
}: {
	readonly session: WorkspaceId;
	readonly workspace: WorkspaceId | undefined;
	readonly thing: ThingId;
	readonly shown: string;
}) {
	const from = workspace ?? session;
	const first = useLocate({ workspace: from, thing });
	// Denied from the session, it may still live where the reader is let in: its place asked only then.
	const elsewhere = workspace === undefined && first.kind === "denied";
	const place = useHeld(ThingPlace, elsewhere ? { thing } : undefined, PLACE);
	const at = place.kind === "ready" ? place.held.data.workspace : undefined;
	const second = useLocate(at === undefined ? undefined : { workspace: at, thing });
	const [located, seen] = elsewhere ? [second, at] : [first, from];
	const row = locatedThing(located);
	if (row?.letIn && seen !== undefined)
		return <Line kind={row.kind} name={row.name} shown={shown} target={{ workspace: row.from ?? seen, thing }} />;
	const denied =
		located.kind === "denied" || place.kind === "unavailable" || place.kind === "failed" || row?.letIn === false;
	return denied ? <NotAvailable /> : null;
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
						<button {...PANE_OPENS} onClick={open} type="button" />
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
					<Button {...PANE_OPENS} data-things-shown-open="" density="compact" hierarchy="secondary" onClick={open}>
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

/** The thing a call names: its argument, whole or in a settled script's cut text (`{"thing":…}`). */
function thingOf(call: CardCall): ThingId | undefined {
	if (call.args.kind === "object") return thingArgument(call.args.value);
	try {
		// The cut text of the arguments' JSON: a trust boundary (a model's).
		return thingArgument(JSON.parse(call.args.text) as JsonObject);
	} catch {
		// Cut short: no thing to name.
		return undefined;
	}
}
