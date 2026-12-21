// The agent to agent tools' steps in the transcript (`toolCard`): each on a run's line and in the steps view in plain
// words, running and done; a send's step shows its message's first line under it, an inbox's says whether it read or
// set one.

import { agentTool, type FacetSelf } from "@earendil-works/pi-roam/v1";
import { type CardCall, toolCard } from "@earendil-works/pi-roam/v1/web/transcript";
import { MessagesKind } from "./contract.ts";
import { messages } from "./messages.ts";

/** Gives each agent to agent tool its card. */
export function a2aCards(self: FacetSelf): void {
	toolCard(self, agentTool(MessagesKind.name, "send"), {
		describe: () => ({ kind: "agent", verb: messages.message("cardSent") }),
		running: () => ({ kind: "agent", verb: messages.message("cardSending") }),
		description: (call) => (call.args.kind === "object" ? firstLine(call.args.value.message) : undefined),
	});
	toolCard(self, agentTool(MessagesKind.name, "answer"), {
		describe: () => ({ kind: "read", verb: messages.message("cardAnswers") }),
		running: () => ({ kind: "read", verb: messages.message("cardReadingAnswers") }),
	});
	toolCard(self, agentTool(MessagesKind.name, "stop"), {
		describe: () => ({ kind: "agent", verb: messages.message("cardStopped") }),
		running: () => ({ kind: "agent", verb: messages.message("cardStopping") }),
	});
	toolCard(self, agentTool(MessagesKind.name, "list"), {
		describe: () => ({ kind: "search", verb: messages.message("cardListed") }),
		running: () => ({ kind: "search", verb: messages.message("cardListing") }),
	});
	toolCard(self, agentTool(MessagesKind.name, "inbox"), {
		describe: (call) => ({ kind: "tool", verb: messages.message(sets(call) ? "cardInboxSet" : "cardInboxRead") }),
		running: (call) => ({
			kind: "tool",
			verb: messages.message(sets(call) ? "cardInboxSetting" : "cardInboxReading"),
		}),
	});
}

/** Whether an inbox call sets the inbox (its arguments name one) rather than reads it. */
function sets(call: CardCall): boolean {
	// Trust boundary: a call's arguments are the model's, never checked by the card.
	return call.args.kind === "object" && call.args.value.inbox !== undefined;
}

/** The first line of `text` when it is one (a call's argument, as the model wrote it); `undefined` otherwise. */
function firstLine(text: unknown): string | undefined {
	// Trust boundary: a call's arguments are the model's, never checked by the card.
	if (typeof text !== "string") return undefined;
	const line = text.split("\n", 1)[0]!.trim();
	return line === "" ? undefined : line;
}
