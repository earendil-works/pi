// The steps of edit and write opened in the steps view (their cards' `Detail`), each as `CodeBlock`s with words of their
// own: an edit's Changes (once done, Durable's diff of the file: line numbers, context; while it runs or once it failed,
// the replacements it asked for), a write's Content in the file's language; a failure's error below them. Never the
// tool's sentence of success ("Successfully replaced 1 block(s)"): the changes say it.

import { useMessages } from "@earendil-works/p4/v1/web";
import type { ToolCall } from "@earendil-works/p4/v1/web/transcript";
import { CodeBlock } from "./code-block.tsx";
import { editChanges, errorText, writtenContent } from "./coding-words.ts";
import { messages } from "./messages.ts";

/** edit's step: its changes, then its error. */
export function EditDetail({ call }: { readonly call: ToolCall }) {
	const { t } = useMessages(messages);
	const changes = editChanges(call);
	return (
		<>
			{changes === undefined ? null : <CodeBlock label={t("changes")} keep="start" {...changes} />}
			<ErrorBlock call={call} />
		</>
	);
}

/** write's step: its content, then its error. */
export function WriteDetail({ call }: { readonly call: ToolCall }) {
	const { t } = useMessages(messages);
	const content = writtenContent(call);
	return (
		<>
			{content === undefined ? null : <CodeBlock label={t("content")} keep="start" {...content} />}
			<ErrorBlock call={call} />
		</>
	);
}

/** A failed call's error (`errorText`), none for any other. */
function ErrorBlock({ call }: { readonly call: ToolCall }) {
	const { t } = useMessages(messages);
	const error = errorText(call);
	return error === undefined ? null : <CodeBlock label={t("error")} code={error} keep="start" error />;
}
