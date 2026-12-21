// The agents' `open` tool's card (target §18, "Tool cards"): the thing shown as the transcript's item card
// (`ThingItem`: its icon, name and Open, or "Showed something · Not available" for a reader not let in on it). The
// opening on every page viewing the session is the session area's (`ShownThings`); the card only draws the call.
//
// A call's details (the thing) exist only while it is live; once its script settled, only its arguments.

import type { JsonValue, ThingId } from "@earendil-works/pi-roam/v1";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { type CardCall, ThingItem, type ToolCard } from "@earendil-works/pi-roam/v1/web/transcript";
import { messages } from "./messages.ts";
import { detailsOf, thingArgument } from "./open-shown.ts";

/** The `open` tool's card. */
export const OPEN_CARD: ToolCard = {
	describe: () => ({ kind: "tool", verb: messages.message("cardShowed") }),
	running: () => ({ kind: "tool", verb: messages.message("cardShowing") }),
	summary: (count, place) => ({ message: messages.message("cardShowedThings", count, place), count }),
	hasResult: (call) => call.status === "done",
	result: ({ call }) => <Shown call={call} details={call.details} />,
	callDetail: ({ call }) => <Shown call={call} details={call.details} />,
	standalone: true,
	item: ({ call }) => <Shown call={call} details={call.details} />,
};

/** A call's thing as the transcript's item card. */
function Shown({ call, details }: { readonly call: CardCall; readonly details: JsonValue | undefined }) {
	const { t } = useMessages(messages);
	const given = detailsOf(details);
	const thing = given?.thing ?? thingOf(call);
	if (call.status !== "done" || thing === undefined) return null;
	return <ThingItem session={call.session} thing={thing} said={t("itemShown")} unseen={t("cardShowedSomething")} />;
}

/** The thing a call's whole arguments name; a cut text (no longer JSON, `CardArgs`) names none. */
function thingOf(call: CardCall): ThingId | undefined {
	return call.args.kind === "object" ? thingArgument(call.args.value) : undefined;
}
