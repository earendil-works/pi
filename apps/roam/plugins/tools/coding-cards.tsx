// The coding tools' cards (`read`, `write`, `edit`, `bash`): their words and descriptions (`coding-words.ts`); their
// steps' details: a command's terminal block (`command-detail.tsx`), an edit's changes and a write's content
// (`file-details.tsx`), a read's output as the steps view shows any call's. A written file is a step like any other, no
// result after the answer: most writes are the work (a scratch script, a throwaway test), not what the turn was for;
// an answer names the files it means as chips.

import type { ToolCard } from "@earendil-works/pi-roam/v1/web/transcript";
import { bashWords, editWords, readWords, writeWords } from "./coding-words.ts";
import { CommandDetail } from "./command-detail.tsx";
import type { CodingTool } from "./contract.ts";
import { EditDetail, WriteDetail } from "./file-details.tsx";

/** The coding tools' cards, by tool name. */
export const CODING_CARDS: readonly { readonly tool: CodingTool; readonly card: ToolCard }[] = [
	{ tool: "read", card: readWords },
	// Their details show what they were given: no input of their own beside it.
	{ tool: "write", card: { ...writeWords, input: () => null, detail: WriteDetail } },
	{ tool: "edit", card: { ...editWords, input: () => null, detail: EditDetail } },
	{ tool: "bash", card: { ...bashWords, input: () => null, detail: CommandDetail } },
];
