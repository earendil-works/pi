// The cards of the coding tools that act on one file (`read`, `write`, `edit`), as small as can be: their words (the
// verb and the file's path), the path as a link that opens the file in the File pane (`FileLink`) over the file shown
// in place when a viewer shows it (`FilePreview`: a picture, a sound, a PDF, a page; nothing for a reader without Use
// on its machine), and the call's output. The full cards come later and replace these.

import { CodeSnippet } from "@earendil-works/elanor-react";
import type { MessageData } from "@earendil-works/p4/v1";
import { FileLink, FilePreview } from "@earendil-works/p4/v1/web/files";
import type { CardCall, Label, ToolCall, ToolCard } from "@earendil-works/p4/v1/web/transcript";
import styles from "./file-cards.module.css";
import { messages } from "./messages.ts";

/** The file tools' cards, by tool name. */
export const FILE_CARDS: readonly { readonly tool: string; readonly card: ToolCard }[] = [
	{ tool: "read", card: fileCard("read", messages.message("cardRead")) },
	{ tool: "write", card: fileCard("edit", messages.message("cardWrite")) },
	{ tool: "edit", card: fileCard("edit", messages.message("cardEdit")) },
];

/** A file tool's card: `verb` and the call's path as its words, the path as a link over its preview, the output below. */
function fileCard(kind: Label["kind"], verb: MessageData): ToolCard {
	return {
		describe: (call) => ({ label: { kind, verb, object: pathOf(call) } }),
		hasResult: (call) => (pathOf(call) === undefined ? false : "after"),
		Result: FileResult,
		Detail: Output,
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

/** The call's output, none while empty. */
function Output({ call }: { readonly call: ToolCall }) {
	return call.output === "" ? null : <CodeSnippet>{call.output}</CodeSnippet>;
}

/** The file a call names: its `path` argument (a model's argument: a trust boundary), if it is text. */
function pathOf(call: CardCall): string | undefined {
	if (call.args.kind !== "object") return undefined;
	const { path } = call.args.value;
	return typeof path === "string" && path !== "" ? path : undefined;
}
