// The model tools' cards' words (target §18, "Tool cards"): each call's verb while it runs and after, and the model it
// called (or the type it listed), from its arguments; a script's call whose arguments were kept cut names none. A
// generation is a row of its own, its images' cards (`images-card.tsx`).

import { agentTool, type MessageData } from "@earendil-works/p4/v1";
import type { CardCall, Label, ToolCard } from "@earendil-works/p4/v1/web/transcript";
import { ModelToolsKind } from "./contract.ts";
import { GeneratedImages } from "./images-card.tsx";
import { messages } from "./messages.ts";

/** The model tools' cards, by tool name. */
export const MODEL_CARDS: readonly { readonly tool: string; readonly card: ToolCard }[] = [
	{ tool: agentTool(ModelToolsKind.name, "models"), card: wordsOf("type", "cardListing", "cardListed") },
	{ tool: agentTool(ModelToolsKind.name, "classify"), card: wordsOf("model", "cardClassifying", "cardClassified") },
	{
		tool: agentTool(ModelToolsKind.name, "generate-images"),
		card: { ...wordsOf("model", "cardGenerating", "cardGenerated"), standalone: true, item: GeneratedImages },
	},
];

/** A card naming its call's argument `field`, with verb `running` while it runs and `done` after. */
function wordsOf(
	field: "type" | "model",
	running: "cardListing" | "cardClassifying" | "cardGenerating",
	done: "cardListed" | "cardClassified" | "cardGenerated",
): ToolCard {
	return {
		describe: (call) => labelOf(call, field, messages.message(done)),
		running: (call) => labelOf(call, field, messages.message(running)),
	};
}

/** `verb` and `call`'s argument `field` when it is a text. */
function labelOf(call: CardCall, field: string, verb: MessageData): Label {
	const value = call.args.kind === "object" ? call.args.value[field] : undefined;
	return { kind: "tool", verb, ...(typeof value === "string" ? { object: value } : {}) };
}
