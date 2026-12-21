// The model tools' cards' words (target §18, "Tool cards"): each call's line while it runs and after, placing the model
// it called, or saying the type it listed (words of their own per type, never the argument's English), from its
// arguments; a script's call whose arguments were kept cut names none. A generation is a row of its own, its images'
// cards (`images-card.tsx`).

import { agentTool } from "@earendil-works/pi-roam/v1";
import type { CardCall, Label, ToolCard } from "@earendil-works/pi-roam/v1/web/transcript";
import { ModelToolsKind } from "./contract.ts";
import { GeneratedImages } from "./images-card.tsx";
import { messages } from "./messages.ts";

/** The model tools' cards, by tool name. */
export const MODEL_CARDS: readonly { readonly tool: string; readonly card: ToolCard }[] = [
	{
		tool: agentTool(ModelToolsKind.name, "models"),
		card: { describe: (call) => listingOf(call, "Listed"), running: (call) => listingOf(call, "Listing") },
	},
	{ tool: agentTool(ModelToolsKind.name, "classify"), card: wordsOf("Classifying", "Classified") },
	{
		tool: agentTool(ModelToolsKind.name, "generate-images"),
		card: { ...wordsOf("Generating", "Generated"), standalone: true, item: GeneratedImages },
	},
];

/**
 * The models tool's words with `verb` for the type `call` lists: a message per type (its arguments are the model's,
 * unchecked here: another value, or none, says no type).
 */
function listingOf(call: CardCall, verb: "Listing" | "Listed"): Label {
	const type = call.args.kind === "object" ? call.args.value.type : undefined;
	const words = type === "image" ? "Image" : type === "classifier" ? "Classifier" : "Nothing";
	return { kind: "tool", verb: messages.message(`card${verb}${words}` as const) };
}

/** A tool's words, as its messages' keys end: `card<Verb>` placing the model, `card<Verb>Nothing` without it. */
type Verb = "Classifying" | "Classified" | "Generating" | "Generated";

/** A card naming its call's model, with verb `running` while it runs and `done` after. */
function wordsOf(running: Verb, done: Verb): ToolCard {
	return {
		describe: (call) => labelOf(call, done),
		running: (call) => labelOf(call, running),
	};
}

/** `verb` placing `call`'s argument `model` when it is a text, else `verb`'s words without it. */
function labelOf(call: CardCall, verb: Verb): Label {
	const value = call.args.kind === "object" ? call.args.value.model : undefined;
	return typeof value === "string"
		? { kind: "tool", verb: messages.message(`card${verb}` as const, value), object: value }
		: { kind: "tool", verb: messages.message(`card${verb}Nothing` as const) };
}
