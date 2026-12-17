// Reads the selected Request and offers a first reply to the built-in Question.

import {
	Button,
	Chip,
	Field,
	Fieldset,
	Heading,
	Radio,
	SelectionControlAndLabel,
	Separator,
	Stack,
	Text,
	TextArea,
} from "@earendil-works/elanor-react";
import {
	checkValue,
	epochNow,
	isChordError,
	Question,
	Request,
	type RequestId,
	type RequestView,
	type Static,
} from "@earendil-works/p4/v1";
import { ChevronLeftIcon, InfoIcon, useAction, useHeld, useMessages } from "@earendil-works/p4/v1/web";
import { type FormEvent, type ReactNode, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import styles from "./inbox.module.css";
import { InboxAsker, InboxEmpty, InboxError, inboxPlaceLabel, RequestAge } from "./inbox-parts.tsx";
import { messages } from "./messages.ts";

type QuestionInput = Static<typeof Question.input>;
type DetailRead = { kind: "ready"; view: RequestView } | { kind: "failed" | "unavailable" };
type AnswerState = {
	draft: string;
	error?: "invalid" | "failed";
	submitted: boolean;
	pending: boolean;
	reread?: { revision: object; uncertain: boolean };
};
const EMPTY_ANSWER: AnswerState = { draft: "", submitted: false, pending: false };

/** A request visit keeps its draft and single pending write if a desktop sheet becomes a drawer. */
export function useAnswerVisit(request: RequestId | undefined) {
	const visit = useMemo(() => ({ request, writing: false }), [request]);
	const [saved, setSaved] = useState<{ visit: typeof visit; value: AnswerState }>();
	const current = useRef<typeof visit | undefined>(visit);
	useLayoutEffect(() => {
		current.current = visit;
		return () => {
			current.current = undefined;
		};
	}, [visit]);
	return {
		visit,
		state: saved?.visit === visit ? saved.value : EMPTY_ANSWER,
		update: (patch: Partial<AnswerState>) => {
			if (current.current !== visit) return;
			setSaved((before) => ({
				visit,
				value: { ...(before?.visit === visit ? before.value : EMPTY_ANSWER), ...patch },
			}));
		},
	};
}

export function InboxDetail({
	request,
	revision,
	connected,
	onBack,
	onRefresh,
	answer,
}: {
	readonly request: RequestId;
	readonly revision: object;
	readonly connected: boolean;
	readonly onBack: () => void;
	readonly onRefresh: (revision: object) => void;
	readonly answer: ReturnType<typeof useAnswerVisit>;
}) {
	const [retaking, setRetaking] = useState(false);
	const hold = useHeld(Request, retaking ? undefined : { request }, []);
	useEffect(() => {
		if (retaking) setRetaking(false);
	}, [retaking]);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const { t } = useMessages(messages);
	const answerError = useId();
	const back = useRef<HTMLButtonElement>(null);
	useEffect(() => back.current?.focus(), []);
	const detail = (content: ReactNode) => (
		<div className={styles.detail} data-coding-inbox-detail={request}>
			<Button
				className={styles.back}
				hierarchy="tertiary"
				iconStart={<ChevronLeftIcon />}
				onClick={onBack}
				ref={back}
			>
				{t("inboxBack")}
			</Button>
			{content}
		</div>
	);
	const read = useAction(held).overlap;
	const action = useAction(held);
	const [retry, setRetry] = useState(0);
	const { draft, error, submitted, pending, reread } = answer.state;
	const viewGrant = held?.can.view;
	const respond = held?.can.respond;
	// An intervening server revision has already invalidated the read from before the submit.
	const writeRefresh = reread?.uncertain || reread?.revision === revision ? reread : undefined;
	const generation = useMemo(
		() => ({ held, revision, retry, connected, writeRefresh }),
		[held, revision, retry, connected, writeRefresh],
	);
	const [result, setResult] = useState<{ generation: typeof generation; read: DetailRead }>();
	useEffect(() => {
		if (viewGrant === undefined || !connected) return;
		let current = true;
		queueMicrotask(() => {
			if (!current) return;
			void read(async (ctx): Promise<DetailRead> => {
				try {
					return { kind: "ready", view: await viewGrant.read({}, ctx) };
				} catch (error) {
					return {
						kind: isChordError(error, "forbidden") || isChordError(error, "gone") ? "unavailable" : "failed",
					};
				}
			}).then((reply) => {
				if (current && reply.kind === "done") setResult({ generation, read: reply.value });
			});
		});
		return () => {
			current = false;
		};
	}, [viewGrant, read, generation, connected]);
	const showing = connected && result?.generation === generation ? result.read : undefined;
	const view = showing?.kind === "ready" ? showing.view : undefined;
	const unavailable =
		hold.kind === "unavailable" || (held !== undefined && viewGrant === undefined) || showing?.kind === "unavailable";
	useEffect(() => {
		if (unavailable && (draft !== "" || error !== undefined)) answer.update({ draft: "", error: undefined });
	}, [unavailable, answer, draft, error]);
	const deadline = view?.outcome === null && view.canAnswer ? view.expiresAt : undefined;
	const deadlineChecked = useRef<typeof deadline>(undefined);
	useEffect(() => {
		if (deadline === undefined || deadlineChecked.current === deadline) return;
		let timer: ReturnType<typeof setTimeout>;
		const atDeadline = () => {
			const left = deadline - epochNow();
			if (left > 0) timer = setTimeout(atDeadline, Math.min(left, 2 ** 31 - 1));
			else {
				// Check each deadline once. A fast device may still get a fresh invitation to answer.
				deadlineChecked.current = deadline;
				setRetry((before) => before + 1);
				onRefresh(revision);
			}
		};
		timer = setTimeout(atDeadline, Math.max(0, Math.min(deadline - epochNow(), 2 ** 31 - 1)));
		return () => clearTimeout(timer);
	}, [deadline, onRefresh, revision]);

	if (unavailable)
		return detail(<InboxEmpty icon={<InfoIcon aria-hidden="true" />}>{t("requestUnavailable")}</InboxEmpty>);
	if (hold.kind === "failed" || showing?.kind === "failed")
		return detail(
			<InboxError
				onRetry={() => {
					if (hold.kind === "failed") setRetaking(true);
					else setRetry((before) => before + 1);
				}}
			>
				{t("requestLoadFailed")}
			</InboxError>,
		);
	const question = questionFor(view);
	const canSubmit = question !== undefined && isWaiting(view) && respond !== undefined && !submitted;
	// Retain the same textarea and the person's own draft during a reread on the same admission.
	// Questions, choices and the submit authority all come from the current reply.
	const previous =
		connected &&
		showing === undefined &&
		held !== undefined &&
		result?.generation.held === held &&
		result.read.kind === "ready"
			? result.read.view
			: undefined;
	const previousQuestion = questionFor(previous);
	const keepText =
		previousQuestion !== undefined &&
		previousQuestion.choices === undefined &&
		isWaiting(previous) &&
		respond !== undefined &&
		!submitted;
	const status =
		view?.outcome?.kind === "expired"
			? "requestExpired"
			: view?.youAnswered
				? "requestAnswered"
				: view !== undefined && view.outcome !== null
					? "requestSettled"
					: canSubmit
						? "requestWaiting"
						: "requestReadOnly";
	const submit = async (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		if (!canSubmit || answer.visit.writing) return;
		if (
			checkValue(Question.answer, { text: draft }) !== undefined ||
			(question.choices === undefined ? draft.trim() === "" : !question.choices.includes(draft))
		) {
			answer.update({ error: "invalid" });
			return;
		}
		answer.visit.writing = true;
		answer.update({ error: undefined, pending: true });
		const reply = await action.run((ctx) => respond.answer({ answer: { text: draft } }, ctx));
		answer.update({
			pending: false,
			submitted: reply.kind === "done",
			error: reply.kind === "failed" ? "failed" : undefined,
			reread: { revision, uncertain: reply.kind === "failed" },
		});
		onRefresh(revision);
		answer.visit.writing = reply.kind === "done";
	};
	return detail(
		<>
			{view === undefined ? (
				<output>{t("loading")}</output>
			) : (
				<header className={styles.detailHeader}>
					<div className={styles.detailTitle}>
						<Heading level={2} size={4}>
							{question?.question ?? view.description}
						</Heading>
						<Chip.Root
							density="compact"
							render={<output />}
							semantic={
								status === "requestWaiting" ? "warning" : status === "requestAnswered" ? "positive" : "neutral"
							}
							variant="soft"
						>
							<Chip.Label>{t(status)}</Chip.Label>
						</Chip.Root>
					</div>
					<div className={styles.requester}>
						<InboxAsker request={view}>
							<Text className={styles.requestContext} render={<span />}>
								{inboxPlaceLabel(view.place)} <span aria-hidden="true">{"·\u00a0"}</span>
								<RequestAge at={view.raisedAt} />
							</Text>
						</InboxAsker>
					</div>
					{view.why === "" ? null : <Text className={styles.reason}>{view.why}</Text>}
				</header>
			)}
			{view !== undefined && view.type !== Question.name && view.available ? (
				<Text>{t("requestOtherType")}</Text>
			) : null}
			{canSubmit || keepText ? (
				<form className={styles.form} noValidate onSubmit={(event) => void submit(event)}>
					<Separator />
					{question?.choices === undefined ? (
						<Field.Root className={styles.answerField} invalid={error === "invalid"}>
							<Field.Label>{t("requestAnswer")}</Field.Label>
							<TextArea
								aria-describedby={canSubmit && error !== undefined ? answerError : undefined}
								disabled={pending}
								onValueChange={(value) => answer.update({ draft: value })}
								rows={4}
								value={draft}
							/>
						</Field.Root>
					) : (
						<Fieldset.Root
							className={styles.answerField}
							disabled={pending}
							render={
								<Radio.Group
									aria-describedby={error === undefined ? undefined : answerError}
									aria-invalid={error === "invalid"}
									onValueChange={(value: string) => answer.update({ draft: value })}
									value={draft}
								/>
							}
						>
							<Fieldset.Legend>{t("requestAnswer")}</Fieldset.Legend>
							<Stack align="stretch" gap="xxSmall">
								{[...new Set(question.choices)].map((choice) => (
									<SelectionControlAndLabel
										className={styles.choice}
										control={
											<Radio.Root data-coding-answer={choice} value={choice}>
												<Radio.Indicator />
											</Radio.Root>
										}
										key={choice}
									>
										{choice}
									</SelectionControlAndLabel>
								))}
							</Stack>
						</Fieldset.Root>
					)}
					{!canSubmit || error === undefined ? null : (
						<InboxError>
							<span id={answerError}>
								{t(error === "invalid" ? "requestInvalidAnswer" : "requestAnswerFailed")}
							</span>
						</InboxError>
					)}
					<div className={styles.answerActions}>
						<Button disabled={!canSubmit} pending={pending} type="submit">
							{t(pending ? "requestSendingAnswer" : "requestSendAnswer")}
						</Button>
					</div>
				</form>
			) : null}
		</>,
	);
}

function questionFor(view: RequestView | undefined): QuestionInput | undefined {
	if (view?.type !== Question.name || !view.available) return undefined;
	// RequestView carries a generic payload. Only the built-in Question schema admits it to this form.
	return checkValue(Question.input, view.input) === undefined ? (view.input as QuestionInput) : undefined;
}

function isWaiting(view: RequestView | undefined): boolean {
	return view?.canAnswer === true && !view.youAnswered && view.outcome === null;
}
