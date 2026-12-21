// The transcript's cards of the agents' board tools (`worker.ts`): each call's words ("Drew 4 items", "Looked at the
// board"); a make's call is a row of its own, also inside a script, ending in the board's item card (the transcript's
// `ThingItem`: its icon, name and Open). The board a make made is its answer's (`{ board }`) while the call is live,
// else its subject's: a settled script keeps only its calls' subjects. A `view`'s picture shows in its step as the
// call's images do.

import { agentTool, type FacetSelf } from "@earendil-works/pi-roam/v1";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import {
	type CardCall,
	type ItemCall,
	type Label,
	ThingItem,
	type ToolCard,
	toolCard,
} from "@earendil-works/pi-roam/v1/web/transcript";
import { BoardKind } from "./contract.ts";
import { messages } from "./messages.ts";
import { countOf, madeOf } from "./tool-calls.ts";

/** Each tool's words in the past tense and while it runs, in the messages. */
const WORDS = {
	make: ["cardMade", "cardMaking"],
	view: ["cardViewed", "cardViewing"],
	read: ["cardRead", "cardReading"],
	draw: ["cardDrew", "cardDrawing"],
	change: ["cardChanged", "cardChanging"],
	erase: ["cardErased", "cardErasing"],
} as const;

/** Gives the board tools their cards in every transcript. */
export function boardToolCards(self: FacetSelf): void {
	for (const [tool, [done, running]] of Object.entries(WORDS)) {
		const card = cardOf(done, running);
		toolCard(
			self,
			agentTool(BoardKind.name, tool),
			tool === "make" ? { ...card, standalone: true, item: Made } : card,
		);
	}
}

/** The card of one tool: its words, and how many items a draw, change or erase named. */
function cardOf(done: string, running: string): ToolCard {
	const label =
		(verb: string) =>
		(call: CardCall): Label => {
			const count = countOf(call.args);
			return {
				kind: "tool",
				verb: messages.message(verb as "cardDrew"),
				...(count === undefined ? {} : { extra: messages.message("cardItems", count) }),
			};
		};
	return {
		describe: label(done),
		running: label(running),
		summary: (count) => ({ message: messages.message("cardBoardSteps", count), count }),
	};
}

/** A make's row: the board it made as the transcript's item card; nothing while it isn't known (a failed make). */
function Made({ call }: { readonly call: ItemCall }) {
	const { t } = useMessages(messages);
	const board = madeOf(call);
	if (board === undefined) return null;
	return <ThingItem session={call.session} thing={board} said={t("itemMade")} unseen={t("cardMadeSomething")} />;
}
