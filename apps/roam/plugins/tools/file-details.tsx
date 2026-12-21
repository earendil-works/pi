// The steps of edit and write opened in the steps view (their cards' `Detail`): an edit's Changes, a write's Content.
// Never the tool's sentence of success ("Successfully replaced 1 block(s)"): the changes say it. Inside the session's
// file links (`FileLinks`): an edit's line numbers open its file at their lines, and plain code its paths at a line.

import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { FileLinks } from "@earendil-works/pi-roam/v1/web/files";
import type { ToolCall } from "@earendil-works/pi-roam/v1/web/transcript";
import { CodeBlock } from "./code-block.tsx";
import { editChanges, errorText, targetOf, writtenContent } from "./coding-words.ts";
import { messages } from "./messages.ts";

/** edit's step: its changes (their numbers linking to its file's lines), then its error. */
export function EditDetail({ call }: { readonly call: ToolCall }) {
	const { t } = useMessages(messages);
	const changes = editChanges(call);
	return (
		<FileLinks session={call.session}>
			{changes === undefined ? null : (
				<CodeBlock label={t("changes")} keep="start" file={targetOf(call)} {...changes} />
			)}
			<ErrorBlock call={call} />
		</FileLinks>
	);
}

/** write's step: its content, then its error. */
export function WriteDetail({ call }: { readonly call: ToolCall }) {
	const { t } = useMessages(messages);
	const content = writtenContent(call);
	return (
		<FileLinks session={call.session}>
			{content === undefined ? null : <CodeBlock label={t("content")} keep="start" {...content} />}
			<ErrorBlock call={call} />
		</FileLinks>
	);
}

/** A failed call's error (`errorText`), none for any other. */
function ErrorBlock({ call }: { readonly call: ToolCall }) {
	const { t } = useMessages(messages);
	const error = errorText(call);
	return error === undefined ? null : <CodeBlock label={t("error")} code={error} keep="start" error />;
}
