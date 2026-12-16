// The coding tools' cards (`read`, `write`, `edit`, `bash`): their words and descriptions (`coding-words.ts`); their
// steps' details: a command's terminal block (`command-detail.tsx`), an edit's changes and a write's content
// (`file-details.tsx`), a read's output as the steps view shows any call's; and a written file as the result after the
// turn's answer, for a write that is done: the file it wrote (a settled script's by the path its tool's subject kept,
// `targetOf`) as the answer's file chip (`PathChip`: a press opens the file in the File pane's pending tab). The file
// itself is not shown in place: the chip opens any file, and a framed one (a page, a PDF) can't size itself to the
// transcript, so in place it would be a tall card scrolling inside the conversation.

import { PathChip, type ToolCall, type ToolCard } from "@earendil-works/p4/v1/web/transcript";
import styles from "./coding-cards.module.css";
import { bashWords, type CodingWords, editWords, readWords, targetOf, writeWords } from "./coding-words.ts";
import { CommandDetail } from "./command-detail.tsx";
import type { CodingTool } from "./contract.ts";
import { EditDetail, WriteDetail } from "./file-details.tsx";

/** The coding tools' cards, by tool name. */
export const CODING_CARDS: readonly { readonly tool: CodingTool; readonly card: ToolCard }[] = [
	{ tool: "read", card: readWords },
	// Their details show what they were given: no input of their own beside it.
	{ tool: "write", card: { ...madeFile(writeWords), input: () => null, detail: WriteDetail } },
	{ tool: "edit", card: { ...editWords, input: () => null, detail: EditDetail } },
	{ tool: "bash", card: { ...bashWords, input: () => null, detail: CommandDetail } },
];

/**
 * A card whose call made a file for the reader: its words, and the file as its result after the turn's answer (Max's
 * Transcript spec, "Result"). Only a write makes one: a read or an edit is the work, not what it was for.
 */
function madeFile(words: CodingWords): ToolCard {
	return {
		...words,
		// Only a write that is done made its file: one that failed, never ran or has no result (a stopped answer's, a
		// faulted call's) stays a step, with its path and error.
		hasResult: (call) => (call.status === "done" && targetOf(call) !== undefined ? "after" : false),
		result: FileResult,
	};
}

/** The call's path as its file's chip. */
function FileResult({ call }: { readonly call: ToolCall }) {
	return (
		<div className={styles.result}>
			<PathChip path={targetOf(call) ?? ""} />
		</div>
	);
}
