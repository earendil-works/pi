// The transcript's cards of the agents' board tools (`worker.ts`): each call's words ("Drew 4 items", "Looked at the
// board"), and after its turn "Open board" for a call on a board, which opens it beside the transcript. A `view`'s
// picture shows in its step as the call's images do; the board is found in the call's arguments (`board`), a make's in
// its answer (`{ board }`).

import { Button } from "@earendil-works/elanor-react";
import { agentTool, type FacetSelf } from "@earendil-works/p4/v1";
import { useMessages } from "@earendil-works/p4/v1/web";
import {
	type CardCall,
	type Label,
	type ToolCard,
	toolCard,
	useSessionSide,
} from "@earendil-works/p4/v1/web/transcript";
import { type BoardId, BoardKind } from "./contract.ts";
import { messages } from "./messages.ts";
import { boardOf, countOf } from "./tool-calls.ts";

/** Each tool's words in the past tense and while it runs, in the messages. */
const WORDS = {
	make: ["cardMade", "cardMaking"],
	view: ["cardViewed", "cardViewing"],
	read: ["cardRead", "cardReading"],
	draw: ["cardDrew", "cardDrawing"],
	change: ["cardChanged", "cardChanging"],
	erase: ["cardErased", "cardErasing"],
	snapshots: ["cardSnapshots", "cardSnapshots"],
} as const;

/** Gives the board tools their cards in every transcript. */
export function boardToolCards(self: FacetSelf): void {
	for (const [tool, [done, running]] of Object.entries(WORDS)) {
		toolCard(self, agentTool(BoardKind.name, tool), cardOf(done, running, tool === "make"));
	}
}

/** The card of one tool: its words, how many items a draw, change or erase named, and "Open board" after its turn. */
function cardOf(done: string, running: string, made: boolean): ToolCard {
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
		hasResult: (call) => (call.status === "done" && boardOf(call, made) !== undefined ? "after" : false),
		result: ({ call }) => <OpenBoard board={boardOf(call, made)} />,
	};
}

/** "Open board": the board beside the transcript; nothing where there is no side pane, or no board. */
function OpenBoard({ board }: { readonly board: BoardId | undefined }) {
	const { t } = useMessages(messages);
	const side = useSessionSide();
	if (side === undefined || board === undefined) return null;
	return (
		<Button data-canvas-open={board} density="compact" hierarchy="tertiary" onClick={() => side.open(board)}>
			{t("cardOpen")}
		</Button>
	);
}
