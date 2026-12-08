// The agents' `open` tool's card (ERNDL-1314; target §18, "Tool cards"): "📋 Release checklist · shown to Anna" with
// Open, the thing named and drawn by the reader's own view of it (`Locate`), so a reader not let in on it sees
// "Showed something · Not available" and no Open. `standalone`: a script's call shows as a row of its own after the
// script. Open opens the thing in the session area around the transcript (`useSessionSide`), focused; where there is
// none (a Super Admin tab), through the view host. `arrived`: when a call ends while the asker's transcript is shown,
// the thing opens there without taking the focus; nobody else's opens anything.
//
// What a call says: its details while it is live (the thing, where it lives, whom it was shown to: `OpenDetails`);
// once its script settled, only its arguments (`{"thing":…}`) and its turn's author (`CardCall.turn`), so the place is
// looked up as the reader (from the session, else the thing's own place).

import { Button, Text } from "@earendil-works/elanor-react";
import type { JsonObject, JsonValue, KindName, PersonId, ThingId, WorkspaceId } from "@earendil-works/p4/v1";
import {
	type ArrivedCall,
	type CardCall,
	type SessionSide,
	type ToolCard,
	useHeldOutcome,
	useKindIcon,
	useLocate,
	useMessages,
	useNames,
	useSessionSide,
	useViewHost,
	useWatch,
} from "@earendil-works/p4/v1/web";
import { sessionWorkspace } from "./contract.ts";
import { locatedThing } from "./locate.ts";
import styles from "./open-card.module.css";
import type { OpenDetails } from "./open-shown.ts";
import { page } from "./page-messages.ts";
import { ThingPlace } from "./thing-place.ts";

/** The `open` tool's card. */
export const OPEN_CARD: ToolCard = {
	describe: () => ({ label: { kind: "tool", verb: page.message("cardShowed") } }),
	running: () => ({ kind: "tool", verb: page.message("cardShowing") }),
	summary: (count) => ({ message: page.message("cardShowedThings", count), count }),
	hasResult: (call) => (call.status === "done" ? "after" : false),
	Result: ({ call }) => <Shown call={call} details={call.details} />,
	CallDetail: ({ call }) => <Shown call={call} details={call.details} />,
	standalone: true,
	arrived: openForAsker,
};

/** Opens the thing a call showed beside the transcript of the person it was shown to, without taking the focus. */
export function openForAsker(
	call: ArrivedCall,
	{ reader, side }: { readonly reader: PersonId | undefined; readonly side: SessionSide | undefined },
): void {
	const details = detailsOf(call.details);
	if (details === undefined || side === undefined || reader !== details.to.person) return;
	side.open({ kind: "thing", workspace: details.workspace, thing: details.thing }, { focus: false });
}

/** A call's line: the thing as the reader sees it, whom it was shown to, and Open. */
function Shown({ call, details }: { readonly call: CardCall; readonly details: JsonValue | undefined }) {
	const { t } = useMessages(page);
	const given = detailsOf(details);
	const thing = given?.thing ?? thingOf(call);
	const asker = given?.to.name ?? (call.turn?.kind === "person" ? call.turn.name : undefined);
	if (call.status !== "done" || thing === undefined) return null;
	const shown = asker === undefined ? t("cardShown") : t("cardShownTo", asker);
	return <Located session={sessionWorkspace(call.session)} shown={shown} thing={thing} workspace={given?.workspace} />;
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
	const place = useHeldOutcome(ThingPlace, elsewhere ? { thing } : undefined);
	const at = useWatch(place.kind === "held" ? place.ref.workspace : undefined);
	const second = useLocate(at === undefined ? undefined : { workspace: at, thing });
	const [located, seen] = elsewhere ? [second, at] : [first, from];
	const row = locatedThing(located);
	if (row?.letIn && seen !== undefined)
		return <Line kind={row.kind} name={row.name} shown={shown} target={{ workspace: row.from ?? seen, thing }} />;
	const denied = located.kind === "denied" || place.kind === "refused" || row?.letIn === false;
	return denied ? <NotAvailable /> : null;
}

/** "📋 Release checklist · shown to Anna  [Open]". */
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
	const { t } = useMessages(page);
	const names = useNames();
	const Icon = useKindIcon()(kind);
	const side = useSessionSide();
	const host = useViewHost();
	const open = () => {
		if (side === undefined) host.openTarget({ kind: "thing", ...target });
		else side.open({ kind: "thing", ...target });
	};
	return (
		<div className={styles.line} data-things-shown={target.thing}>
			<span className={styles.icon} aria-hidden="true">
				<Icon />
			</span>
			<Text className={styles.words}>
				<span className={styles.name}>{names.thing(kind, name)}</span>
				<span className={styles.to}> · {shown}</span>
			</Text>
			<Button data-things-shown-open="" density="compact" hierarchy="secondary" onClick={open}>
				{t("cardOpen")}
			</Button>
		</div>
	);
}

/** "Showed something · Not available": the reader isn't let in on the thing. */
function NotAvailable() {
	const { t } = useMessages(page);
	return (
		<div className={styles.line} data-things-shown-unavailable="">
			<Text className={styles.words}>
				<span className={styles.name}>{t("cardShowedSomething")}</span>
				<span className={styles.to}> · {t("notAvailable")}</span>
			</Text>
		</div>
	);
}

/**
 * A call's details as `open` writes them (`OpenDetails`, `open-tool.ts`), `undefined` before they are written, for a
 * call that refused, and once its script settled (which keeps none).
 */
function detailsOf(details: JsonValue | undefined): OpenDetails | undefined {
	// The tool's own worker writes them, always as `OpenDetails`.
	return details as OpenDetails | undefined;
}

/** The thing a call names: its argument (a model's: a trust boundary), whole or in a settled script's cut text. */
function thingOf(call: CardCall): ThingId | undefined {
	let args: JsonObject | undefined;
	if (call.args.kind === "object") args = call.args.value;
	else {
		try {
			args = JSON.parse(call.args.text) as JsonObject;
		} catch {
			// A cut text: no thing to name.
			return undefined;
		}
	}
	const { thing } = args ?? {};
	return typeof thing === "string" && thing !== "" ? (thing as ThingId) : undefined;
}
