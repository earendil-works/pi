// The coding tools' cards (`read`, `write`, `edit`, `bash`): their steps' details and a done write's file after it.

import { FilePreview } from "@earendil-works/p4/v1/web/files";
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

/** The call's path as its file's chip, then the file in place when a viewer shows it (once done: it wrote it). */
function FileResult({ call }: { readonly call: ToolCall }) {
	const path = targetOf(call) ?? "";
	return (
		<div className={styles.result}>
			<PathChip path={path} />
			{call.status === "done" ? <FilePreview path={path} session={call.session} /> : null}
		</div>
	);
}
