// "Doesn't work?" under a sign-in waiting in the browser, unfolded in place under its steps: the ways out the flow
// leaves (the address the browser ended on, pasted; the choice's other ways).

import { ActionRow, ErrorLine, type Result, RowList, useMessages } from "@earendil-works/p4/v1/web";
import { useState } from "react";
import { PromptField, saidText } from "./attempt-steps.tsx";
import type { Chose, Prompt, PromptId } from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./sign-in-form.module.css";

/**
 * The ways out, for a flow signing in to `providerName`: `paste`, the flow's pasted-code question while it asks one,
 * answered by `onAnswer` (its refusal said under the field; a taken one folds the ways away);
 * `others`, the choice's other options, each starting the attempt again by `onOther`.
 */
export function DoesntWork({
	paste,
	others,
	providerName,
	pending,
	onAnswer,
	onOther,
}: {
	readonly paste: Extract<Prompt, { readonly type: "manual_code" }> | undefined;
	readonly others: Chose["others"];
	readonly providerName: string;
	/** Whether a call of the form's is out: the paste takes no second answer meanwhile. */
	readonly pending: boolean;
	readonly onAnswer: (prompt: PromptId, value: string) => Promise<Result<null>>;
	readonly onOther: (option: string) => void;
}) {
	const { t } = useMessages(messages);
	const [refused, setRefused] = useState<string | undefined>(undefined);
	const answer = async (prompt: PromptId, value: string) => {
		setRefused(undefined);
		const sent = await onAnswer(prompt, value);
		// Busy: the answer sent before is still out, and its own outcome finishes the attempt or says why.
		if (sent.kind === "failed") setRefused(sent.error);
	};
	return (
		<div className={styles.ways} data-providers-doesnt-work-ways="">
			{paste === undefined ? null : (
				<PromptField
					key={paste.prompt}
					message={t("pasteEndedOn")}
					onAnswer={answer}
					pending={pending}
					placeholder={paste.placeholder}
					prompt={paste}
				/>
			)}
			<ErrorLine text={refused} />
			{others.length === 0 ? null : (
				<RowList>
					{others.map(({ option, label }) => (
						<ActionRow
							data={{ "data-providers-other": option }}
							key={option}
							label={saidText(label, t, providerName)}
							onChoose={() => onOther(option)}
						/>
					))}
				</RowList>
			)}
		</div>
	);
}
