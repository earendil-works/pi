// bash's step opened in the steps view (its card's `Detail`): one terminal block, the command once after its prompt
// (`$ npm test`), then its output's last lines (live while it runs), "Show all 38 lines" opening the rest in place;
// long lines wrap, nothing scrolls sideways; a failed command's block marked in the negative colour; when Durable spilled
// the output to a file, one quiet line naming it. The copy button copies the command and the whole output as shown.

import { Button, CodeSnippet, CopyButton, Text } from "@earendil-works/elanor-react";
import { useMessages } from "@earendil-works/p4/v1/web";
import type { ToolCall } from "@earendil-works/p4/v1/web/transcript";
import { useMemo, useState } from "react";
import { commandOf } from "./coding-words.ts";
import styles from "./command-detail.module.css";
import { messages } from "./messages.ts";

/** The output's lines shown until the reader opens the rest: a command's result is at its end. */
const TAIL = 10;

/** The words before the path in Durable's `full_output` diagnostic. */
const FULL_OUTPUT = /^Full output:\s*/;

/** bash's call `call` as a terminal block. */
export function CommandDetail({ call }: { readonly call: ToolCall }) {
	const { t } = useMessages(messages);
	const [all, setAll] = useState(false);
	const command = commandOf(call);
	const lines = useMemo(() => {
		const output = call.output.trimEnd();
		return output === "" ? [] : output.split("\n");
	}, [call.output]);
	const cut = lines.length > TAIL && !all;
	const shown = cut ? lines.slice(-TAIL) : lines;
	const failed = call.status === "error" || call.status === "interrupted";
	const spilled = call.diagnostics.find((each) => each.code === "full_output")?.message.replace(FULL_OUTPUT, "");
	return (
		<section className={styles.command} data-tools-command={failed ? "failed" : "done"}>
			<span className={styles.head}>
				<span className={styles.label}>{t("terminal")}</span>
				<CopyButton value={`$ ${command}\n${lines.join("\n")}`} aria-label={t("copy")} density="compact" />
			</span>
			<CodeSnippet className={styles.box}>
				<span className={styles.prompt} aria-hidden="true">
					{"$ "}
				</span>
				<span className={styles.line}>{command}</span>
				{shown.length === 0 ? null : `\n${shown.join("\n")}`}
			</CodeSnippet>
			{lines.length > TAIL ? (
				<Button
					className={styles.toggle}
					hierarchy="tertiary"
					density="compact"
					aria-expanded={all}
					onClick={() => setAll(!all)}
				>
					{all ? t("showLastLines", TAIL) : t("showAllLines", lines.length)}
				</Button>
			) : null}
			{spilled === undefined ? null : (
				<Text className={styles.note} data-tools-command-spilled="">
					{t("fullOutput", spilled)}
				</Text>
			)}
		</section>
	);
}
