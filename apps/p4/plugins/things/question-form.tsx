// A Question offers the same checked text or exact choice in both hosts.

import {
	Button,
	Field,
	Fieldset,
	Radio,
	SelectionControlAndLabel,
	Separator,
	Stack,
	Text,
	TextArea,
} from "@earendil-works/elanor-react";
import { checkValue, Question, type Static } from "@earendil-works/p4/v1";
import { type RequestFormProps, useMessages } from "@earendil-works/p4/v1/web";
import { useId, useState } from "react";
import { page } from "./page-messages.ts";
import styles from "./request-card.module.css";
import { choiceLabels, RequestActions, ResponseError } from "./request-card.tsx";

type Props = RequestFormProps<Static<typeof Question.input>, Static<typeof Question.answer>>;

export function QuestionForm({
	input,
	compact,
	status,
	mine,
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
	if (!compact && !refreshing && status === "resolved" && mine) {
		return (
			<Stack align="stretch" gap="small">
				<Separator />
				<Text className={styles.label}>{t("questionAnswer")}</Text>
				<Text className={styles.words}>{mine.text}</Text>
			</Stack>
		);
	}
	// Keep the focused text field and its caret on a revision. The prompt, choices and authority require a fresh read.
	if (!canAnswer && !(refreshing && input.choices === undefined)) return null;
	const choices = input.choices === undefined ? undefined : [...new Set(input.choices)];
	const labels = choices && choiceLabels(choices);
	const text = draft?.text ?? "";
	const change = (text: string) => {
		setInvalid(false);
		setDraft({ text });
	};
	const tooLong = choices === undefined && text.length > 0 && checkValue(Question.answer, { text }) !== undefined;
	const valid = choices === undefined ? text.trim() !== "" && !tooLong : choices.includes(text);
	const error = canAnswer && (invalid || tooLong || failed);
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
				<Field.Root className={styles.answerField} invalid={invalid || tooLong}>
					{!compact && <Field.Label>{t("questionAnswer")}</Field.Label>}
					<TextArea
						aria-describedby={error ? errorId : undefined}
						aria-label={t("questionAnswer")}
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
						{choices.map((choice, index) => (
							<SelectionControlAndLabel
								className={styles.choice}
								key={choice}
								control={
									<Radio.Root data-coding-answer={choice} value={choice}>
										<Radio.Indicator />
									</Radio.Root>
								}
							>
								{labels?.[index]}
							</SelectionControlAndLabel>
						))}
					</Stack>
				</Fieldset.Root>
			)}
			{error && (
				<ResponseError>
					<span id={errorId}>{t(invalid || tooLong ? "requestInvalidAnswer" : "requestAnswerFailed")}</span>
				</ResponseError>
			)}
			<RequestActions pending={pending || !canAnswer} decline={decline}>
				<Button disabled={!canAnswer || tooLong || (compact && !valid)} pending={pending} type="submit">
					{t(pending ? "questionSubmitting" : "questionSubmit")}
				</Button>
			</RequestActions>
		</form>
	);
}
