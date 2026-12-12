// The coding tools' cards (`read`, `write`, `edit`, `bash`): their words and descriptions (`coding-words.ts`); their
// steps' details: a command's terminal block (`command-detail.tsx`), an edit's changes and a write's content
// (`file-details.tsx`), a read's output as the steps view shows any call's; and a written file as the result after the
// turn's answer: the call's path as a link that opens the file in the File pane (`FileLink`) over the file shown in
// place when a viewer shows it (`FilePreview`: a picture, a sound, a PDF, a page; nothing for a reader without Use on
// its machine).

import { FileLink, FilePreview } from "@earendil-works/p4/v1/web/files";
import type { CardCall, ToolCall, ToolCard } from "@earendil-works/p4/v1/web/transcript";
import styles from "./coding-cards.module.css";
import { bashWords, type CodingWords, editWords, readWords, writeWords } from "./coding-words.ts";
import { CommandDetail } from "./command-detail.tsx";
import type { CodingTool } from "./contract.ts";
import { EditDetail, WriteDetail } from "./file-details.tsx";

/** The coding tools' cards, by tool name. */
export const CODING_CARDS: readonly { readonly tool: CodingTool; readonly card: ToolCard }[] = [
	{ tool: "read", card: readWords },
	// Their details show what they were given: no input of their own beside it.
	{ tool: "write", card: { ...madeFile(writeWords), input: () => null, Detail: WriteDetail } },
	{ tool: "edit", card: { ...editWords, input: () => null, Detail: EditDetail } },
	{ tool: "bash", card: { ...bashWords, input: () => null, Detail: CommandDetail } },
];

/**
 * A card whose call made a file for the reader: its words, and the file as its result after the turn's answer (Max's
 * Transcript spec, "Result"). Only a write makes one: a read or an edit is the work, not what it was for.
 */
function madeFile(words: CodingWords): ToolCard {
	return {
		...words,
		hasResult: (call) => (pathOf(call) === undefined ? false : "after"),
		Result: FileResult,
	};
}

/** The call's path as a link, then the file in place when a viewer shows it (once the call is done: it wrote it). */
function FileResult({ call }: { readonly call: ToolCall }) {
	const path = pathOf(call) ?? "";
	return (
		<div className={styles.result}>
			<FileLink path={path} session={call.session} />
			{call.status === "done" ? <FilePreview path={path} session={call.session} /> : null}
		</div>
	);
}

/** The file a call names: its `path` argument (a model's argument: a trust boundary), if it is text. */
function pathOf(call: CardCall): string | undefined {
	if (call.args.kind !== "object") return undefined;
	const { path } = call.args.value;
	return typeof path === "string" && path !== "" ? path : undefined;
}
