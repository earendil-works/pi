// "Doesn't work?" under a sign-in waiting in the browser (`sign-in-form.tsx`): a small button opening a sheet (a modal on
// a desktop, a drawer on a phone, Back closing it) with the ways out the flow leaves: paste the address the browser
// ended on (the flow's pasted-code question, while it asks one and the form doesn't ask it as a step: where the browser
// comes back by itself), and the choice's other ways, as the server said them
// ("Use a code on another device", "Paste a code instead": the attempt started again on that way). A paste closes the
// sheet once the flow took it; refused, the sheet stays with the paste and says why.

import { Button } from "@earendil-works/elanor-react";
import {
	ActionRow,
	ErrorLine,
	type Result,
	RowList,
	SheetFrame,
	useMessages,
	useSheet,
} from "@earendil-works/p4/v1/web";
import { useRef, useState } from "react";
import { PromptField, saidText } from "./attempt-steps.tsx";
import type { Chose, Prompt, PromptId } from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./sign-in-form.module.css";

/** The sheet's id in its own `useSheet`. */
const SHEET = "doesnt-work";

/**
 * The button and its sheet, for a flow signing in to `providerName`: `paste`, the flow's pasted-code question while it
 * asks one, answered by `onAnswer` (its result: whether the flow took it); `others`, the choice's other options, each
 * starting the attempt again by `onOther`.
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
	const sheet = useSheet();
	// Each opening of the sheet: an answer landing once its opening ended (closed, opened again) acts on nothing.
	const opening = useRef(0);
	const [refused, setRefused] = useState<string | undefined>(undefined);
	const answer = async (prompt: PromptId, value: string) => {
		const mine = opening.current;
		setRefused(undefined);
		const sent = await onAnswer(prompt, value);
		if (mine !== opening.current || !sheet.isOpen(SHEET)) return;
		if (sent.kind === "done") sheet.close();
		// Busy: the answer sent before is still out, and its own outcome closes the sheet or says why.
		else if (sent.kind === "failed") setRefused(sent.error);
	};
	return (
		<>
			<Button
				data-providers-doesnt-work=""
				density="compact"
				hierarchy="tertiary"
				onClick={() => {
					opening.current++;
					setRefused(undefined);
					sheet.open(SHEET);
				}}
				type="button"
			>
				{t("doesntWork")}
			</Button>
			{sheet.isOpen(SHEET) ? (
				<SheetFrame onClose={sheet.close} title={t("doesntWork")}>
					<div className={styles.sheet} data-providers-doesnt-work-sheet="">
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
										onChoose={() => {
											sheet.close();
											onOther(option);
										}}
									/>
								))}
							</RowList>
						)}
					</div>
				</SheetFrame>
			) : null}
		</>
	);
}
