// "Doesn't work?" under a sign-in waiting in the browser, for the sign-in form and the sign-in press alike: its button,
// and its ways unfolded in place under the steps, the ways out the flow leaves (the address the browser ended on,
// pasted; the choice's other ways). Which attempt's ways are unfolded is `useDoesntWork`'s.

import { Button } from "@earendil-works/elanor-react";
import { ActionRow, ErrorLine, type Result, RowList, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import { PromptField, saidText } from "./attempt-steps.tsx";
import type { AttemptId, Chose, Prompt, PromptId } from "./contract.ts";
import { messages } from "./messages.ts";
import type { SignInAttempt } from "./sign-in-attempt.ts";
import styles from "./sign-in-form.module.css";

/** "Doesn't work?" of the attempt shown: whether its ways are unfolded, unfolding them, and what they answer by. */
export type DoesntWorkFold = {
	readonly unfolded: boolean;
	readonly unfold: () => void;
	/** The paste: taken, the ways fold while the flow finishes with it. */
	readonly onAnswer: (prompt: PromptId, value: string) => Promise<Result<null>>;
	/** Another way: the attempt again, its choice answered by `option`, the ways folded at once. */
	readonly onOther: (option: string) => void;
};

/**
 * "Doesn't work?" of `attempt`'s `shown` attempt, unfolded only while `offered`: another attempt (Try again, another
 * way) shows it folded.
 */
export function useDoesntWork(
	attempt: Pick<SignInAttempt, "shown" | "answer" | "startOther">,
	offered: boolean,
): DoesntWorkFold {
	const { shown, answer, startOther } = attempt;
	const [helpFor, setHelpFor] = useState<AttemptId | undefined>(undefined);
	return {
		unfolded: offered && shown !== undefined && helpFor === shown.attempt,
		unfold: () => setHelpFor(shown?.attempt),
		onAnswer: async (prompt, value) => {
			const sent = await answer(prompt, value);
			if (sent.kind === "done") setHelpFor(undefined);
			return sent;
		},
		onOther: (option) => {
			// Folded at once: the ended attempt's paste is no longer the step.
			setHelpFor(undefined);
			if (shown !== undefined) startOther(shown.method, option);
		},
	};
}

/** The "Doesn't work?" button, unfolding the ways of the attempt waiting in the browser. */
export function DoesntWorkButton({ onUnfold }: { readonly onUnfold: () => void }) {
	const { t } = useMessages(messages);
	return (
		<Button data-providers-doesnt-work="" density="compact" hierarchy="tertiary" onClick={onUnfold} type="button">
			{t("doesntWork")}
		</Button>
	);
}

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
