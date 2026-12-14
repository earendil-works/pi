// bash's step opened in the steps view (its card's `Detail`): one terminal block (`CodeBlock`), the command once after
// its prompt (`$ npm test`), then its output's last lines (live while it runs) until "Show all N lines", the output as
// the command wrote it (empty lines and trailing spaces kept); a failed command's block marked in the negative colour.
// Under it, in the negative colour, why it failed when its exit code doesn't say it (a timeout, an abort: Durable's
// error diagnostics but `exit_code`), and, when Durable spilled the output to a file, one quiet line naming it. Copy
// copies the command and the output as written.

import { Text } from "@earendil-works/elanor-react";
import { useMessages } from "@earendil-works/p4/v1/web";
import type { ToolCall } from "@earendil-works/p4/v1/web/transcript";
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
		<>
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
		</>
	);
}
