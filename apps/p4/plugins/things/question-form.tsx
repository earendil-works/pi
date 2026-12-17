// A Question offers the same checked text or exact choice in both hosts.

import {
	Button,
	Field,
	Fieldset,
	Radio,
	SelectionControlAndLabel,
	Separator,
	Stack,
	TextArea,
} from "@earendil-works/elanor-react";
import { checkValue, Question, type Static } from "@earendil-works/p4/v1";
import { type RequestFormProps, useMessages } from "@earendil-works/p4/v1/web";
import { useId, useState } from "react";
import { page } from "./page-messages.ts";
import { RequestActions, ResponseError } from "./request-card.tsx";
import styles from "./request-entries.module.css";

type Props = RequestFormProps<Static<typeof Question.input>, Static<typeof Question.answer>>;

export function QuestionForm({
	input,
	compact,
	draft,
	setDraft,
	canAnswer,
	answer,
	decline,
	refreshing,
	pending,
	failed,
}: Props) {
	const { t } = useMessages(page);
	const [invalid, setInvalid] = useState(false);
	const errorId = useId();
	const choices = input.choices;
	// Keep the focused text field and its caret on a revision. The prompt, choices and authority require a fresh read.
	if (!canAnswer && !(refreshing && choices === undefined)) return null;
	const text = draft?.text ?? "";
	const change = (text: string) => {
		setInvalid(false);
		setDraft({ text });
	};
	const valid =
		choices === undefined
			? text.trim() !== "" && checkValue(Question.answer, { text }) === undefined
			: choices.includes(text);
	const error = canAnswer && (invalid || failed);
	return (
		<form
			className={styles.form}
			noValidate
			onSubmit={(event) => {
				event.preventDefault();
				if (!canAnswer || pending) return;
				if (!valid) setInvalid(true);
				else void answer({ text });
			}}
		>
			{!compact && <Separator />}
			{choices === undefined ? (
				<Field.Root className={styles.answerField} invalid={invalid}>
					{!compact && <Field.Label>{t("questionAnswer")}</Field.Label>}
					<TextArea
						aria-describedby={error ? errorId : undefined}
						aria-label={t("questionAnswer")}
						maxLength={compact ? 4000 : undefined}
						placeholder={compact ? t("questionAnswer") : undefined}
						disabled={pending}
						onValueChange={change}
						rows={compact ? 2 : 4}
						value={text}
					/>
				</Field.Root>
			) : (
				<Fieldset.Root
					className={styles.answerField}
					disabled={pending}
					render={
						<Radio.Group
							aria-label={t("questionAnswer")}
							aria-describedby={error ? errorId : undefined}
							aria-invalid={invalid}
							onValueChange={change}
							value={text}
						/>
					}
				>
					{!compact && <Fieldset.Legend>{t("questionAnswer")}</Fieldset.Legend>}
					<Stack align="stretch" gap="xxSmall">
						{[...new Set(choices)].map((choice) => (
							<SelectionControlAndLabel
								className={styles.choice}
								key={choice}
								control={
									<Radio.Root data-coding-answer={choice} value={choice}>
										<Radio.Indicator />
									</Radio.Root>
								}
							>
								{choice}
							</SelectionControlAndLabel>
						))}
					</Stack>
				</Fieldset.Root>
			)}
			{error && (
				<ResponseError>
					<span id={errorId}>{t(invalid ? "requestInvalidAnswer" : "requestAnswerFailed")}</span>
				</ResponseError>
			)}
			<RequestActions pending={pending || !canAnswer} decline={decline}>
				<Button disabled={!canAnswer || (compact && !valid)} pending={pending} type="submit">
					{t(pending ? "questionSubmitting" : "questionSubmit")}
				</Button>
			</RequestActions>
		</form>
	);
}
