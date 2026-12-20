// The model tools' cards' words (target §18, "Tool cards"): each call's line while it runs and after, placing the model
// it called (or the type it listed), from its arguments; a script's call whose arguments were kept cut names none. A
// generation is a row of its own, its images' cards (`images-card.tsx`).

import { agentTool } from "@earendil-works/p4/v1";
import type { CardCall, Label, ToolCard } from "@earendil-works/p4/v1/web/transcript";
import { ModelToolsKind } from "./contract.ts";
import { GeneratedImages } from "./images-card.tsx";
import { messages } from "./messages.ts";

/** The model tools' cards, by tool name. */
export const MODEL_CARDS: readonly { readonly tool: string; readonly card: ToolCard }[] = [
	{ tool: agentTool(ModelToolsKind.name, "models"), card: wordsOf("type", "Listing", "Listed") },
	{ tool: agentTool(ModelToolsKind.name, "classify"), card: wordsOf("model", "Classifying", "Classified") },
	{
		tool: agentTool(ModelToolsKind.name, "generate-images"),
		card: { ...wordsOf("model", "Generating", "Generated"), standalone: true, item: GeneratedImages },
	},
];

/** A tool's words, as its messages' keys end: `card<Verb>` placing the argument, `card<Verb>Nothing` without it. */
type Verb = "Listing" | "Listed" | "Classifying" | "Classified" | "Generating" | "Generated";

/** A card naming its call's argument `field`, with verb `running` while it runs and `done` after. */
function wordsOf(field: "type" | "model", running: Verb, done: Verb): ToolCard {
	return {
		describe: (call) => labelOf(call, field, done),
		running: (call) => labelOf(call, field, running),
	};
}

/** `verb` placing `call`'s argument `field` when it is a text, else `verb`'s words without it. */
function labelOf(call: CardCall, field: string, verb: Verb): Label {
	const value = call.args.kind === "object" ? call.args.value[field] : undefined;
	return typeof value === "string"
		? { kind: "tool", verb: messages.message(`card${verb}` as const, value), object: value }
		: { kind: "tool", verb: messages.message(`card${verb}Nothing` as const) };
}
