// bash's step opened in the steps view (its card's `Detail`): the command after its prompt and its output in one block.
// The output shows as the command wrote it (empty lines and trailing spaces kept), the files it names at a line linked
// to them (`FileLinks`: `src/app.ts:12:5` opens the file at line 12).

import { Text } from "@earendil-works/elanor-react";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { FileLinks } from "@earendil-works/pi-roam/v1/web/files";
import type { ToolCall } from "@earendil-works/pi-roam/v1/web/transcript";
import styles from "./code-block.module.css";
import { CodeBlock } from "./code-block.tsx";
import { callFailed, commandErrors, commandOf } from "./coding-words.ts";
import { messages } from "./messages.ts";

/** The words before the path in Durable's `full_output` diagnostic. */
const FULL_OUTPUT = /^Full output:\s*/;

/** bash's call `call` as a terminal block. */
export function CommandDetail({ call }: { readonly call: ToolCall }) {
	const { t } = useMessages(messages);
	const command = commandOf(call);
	const errors = commandErrors(call);
	const spilled = call.diagnostics.find((each) => each.code === "full_output")?.message.replace(FULL_OUTPUT, "");
	return (
		<FileLinks session={call.session}>
			<CodeBlock
				label={t("terminal")}
				code={call.output}
				keep="end"
				prompt={command}
				error={callFailed(call.status)}
				copy={call.output === "" ? `$ ${command}` : `$ ${command}\n${call.output}`}
			/>
			{errors === undefined ? null : (
				<Text className={styles.error} data-tools-command-error="">
					{errors}
				</Text>
			)}
			{spilled === undefined ? null : (
				<Text className={styles.note} data-tools-command-spilled="">
					{t("fullOutput", spilled)}
				</Text>
			)}
		</FileLinks>
	);
}
