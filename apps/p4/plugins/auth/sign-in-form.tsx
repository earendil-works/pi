// The sign-in form (its token is `SignInForm` from `/v1/web/auth`): one flow's sign-in on the person's own page, over
// `CredentialSignIn`, as rows. It picks the method (one choice row per method, the chosen one checked),
// starts the person's attempt (or resumes their running one of this flow, thing and method, after a reload or on
// another device), and shows what the flow sends in the order it sends it, its steps numbered as they come: an address to open
// (a row opening it in a new tab, never navigating the page), a device code (its row with Copy, then the address), a
// question (a row with its field typed in place: text, a secret masked with Show, a pasted code; a choice as rows),
// progress and notes (muted lines, with their links). pi-ai's texts show in the person's words (`pi-ai-texts.ts`),
// the provider named. It hands the finished attempt's id on. An ended attempt shows its message (a failure's words
// kept below it as a detail when the form doesn't know them) with Try again, which answers the attempt's choice as the
// person last answered it (Anthropic's way of signing in), so it goes on where they were. Leaving the form while the
// attempt runs cancels it. The credential is never in the page.

import { Button, CopyButton, Input, Text } from "@earendil-works/elanor-react";
import { BACKGROUND_CONTEXT, type Context, type MessageData } from "@earendil-works/p4/v1";
import {
	ActionRow,
	CheckIcon,
	ChoiceList,
	ChoiceRow,
	ErrorLine,
	RowList,
	RowNote,
	useAction,
	useHeld,
	useMessages,
	useMessageText,
	useNarrowViewport,
	useWatch,
	ValueRow,
} from "@earendil-works/p4/v1/web";
import { type ComponentType, type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { type Attempt, type AttemptId, CredentialSignIn, type Notice, type Prompt, type PromptId } from "./contract.ts";
import type { SignInFormProps } from "./contract.web.ts";
import { messages } from "./messages.ts";
import { type Failure, failureOf, noteOf, optionOf, questionOf } from "./pi-ai-texts.ts";
import styles from "./sign-in-form.module.css";

/** The form: see the file's head. */
export function SignInFormView({ flow, name: providerName, onDone, onUndone, forThing }: SignInFormProps) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const sign = useHeld(CredentialSignIn, {});
	const flows = useWatch(sign?.flows);
	const attempt = useWatch(sign?.attempt);
	const action = useAction();
	const methods = flows
		?.find((offered) => offered.flow === flow)
		?.methods.filter(({ method }) => forThing?.methods?.includes(method) ?? true);
	// The person's attempt of this flow for this thing, if any (a running one is resumed, whichever method it runs).
	const mine =
		attempt !== null && attempt !== undefined && attempt.flow === flow && attempt.thing === (forThing?.thing ?? null)
			? attempt
			: undefined;
	const [method, setMethod] = useState<string | undefined>(undefined);
	const chosen = method ?? mine?.method ?? methods?.[0]?.method;
	// A sign-in for a thing starts through the thing; one for none through the person's own sign-ins.
	const startBy = useCallback(
		(by: string, context: Context) =>
			forThing === undefined ? sign!.start({ flow, method: by }, context) : forThing.start(by, context),
		[sign, flow, forThing],
	);
	const start = (next: string) => {
		setMethod(next);
		if (sign !== undefined) action.run((ctx) => startBy(next, ctx));
	};
	// The choice the person last made (its question's text and the option), and the one Try again answers for them.
	const picked = useRef<Picked | undefined>(undefined);
	const repeat = useRef<Picked | undefined>(undefined);
	const asking = mine?.status === "working" ? mine.prompt : null;
	const answer = (prompt: PromptId, value: string) => {
		if (asking?.prompt === prompt && asking.type === "select")
			picked.current = { said: asking.message, option: value };
		action.run((ctx) => sign!.answer({ prompt, value }, ctx));
	};
	// The retried attempt's first question: the choice Try again repeats, if it asks it again; any other ends the repeat.
	useEffect(() => {
		const again = repeat.current;
		if (again === undefined || asking === null) return;
		repeat.current = undefined;
		if (
			asking.type === "select" &&
			asking.message === again.said &&
			asking.options.some(({ option }) => option === again.option)
		) {
			action.run((ctx) => sign!.answer({ prompt: asking.prompt, value: again.option }, ctx));
		}
	}, [asking, sign, action]);
	// A running attempt is cancelled when the form goes (Cancel, Escape, Back); a finished one stays for the make.
	const running = useRef<{ readonly attempt: Attempt | undefined; readonly cancel: (id: AttemptId) => void }>(
		undefined,
	);
	running.current = {
		attempt: mine,
		// The cancel at unmount outlives the component: no context of its own.
		cancel: (id) => void sign?.cancel({ attempt: id }, BACKGROUND_CONTEXT).catch(() => undefined),
	};
	useEffect(
		() => () => {
			const now = running.current;
			if (now?.attempt?.status === "working") now.cancel(now.attempt.attempt);
		},
		[],
	);
	// Starts this method's attempt unless the person's running or finished one of this flow and method is shown.
	const started = useRef(false);
	useEffect(() => {
		if (started.current || sign === undefined || chosen === undefined || attempt === undefined) return;
		started.current = true;
		if (mine !== undefined && mine.method === chosen && mine.status !== "ended") return;
		action.run((ctx) => startBy(chosen, ctx));
	}, [sign, chosen, attempt, mine, startBy, action]);
	// The finished attempt handed on last: only the one shown counts (its method the chosen one).
	const handed = useRef<AttemptId | undefined>(undefined);
	const finished = mine?.status === "done" && mine.method === chosen ? mine.attempt : undefined;
	useEffect(() => {
		if (handed.current === finished) return;
		handed.current = finished;
		if (finished === undefined) onUndone?.();
		else onDone(finished);
	}, [finished, onDone, onUndone]);
	if (methods === undefined) return <Text>{flows === undefined ? t("working") : t("noSignIn")}</Text>;
	return (
		<div className={styles.form} data-providers-sign-in={flow}>
			{methods.length > 1 && chosen !== undefined ? (
				<ChoiceList>
					{methods.map(({ method: id, label }) => (
						<ChoiceRow
							current={id === chosen}
							data={{ "data-providers-method-item": id }}
							end={id === chosen ? <CheckIcon /> : undefined}
							Icon={undefined}
							key={id}
							name={text(label)}
							onChoose={() => {
								if (id === chosen) return;
								repeat.current = undefined;
								start(id);
							}}
						/>
					))}
				</ChoiceList>
			) : null}
			{mine === undefined || mine.method !== chosen ? null : (
				<AttemptSteps
					attempt={mine}
					onAnswer={answer}
					onRetry={() => {
						repeat.current = picked.current;
						start(mine.method);
					}}
					providerName={providerName}
				/>
			)}
			<ErrorLine text={action.error} />
		</div>
	);
}

/** A choice the person made: its question's text as the flow asked it, and the option. */
type Picked = { readonly said: string; readonly option: string };

/** What the person reads for `said` from the flow: its words as `known` says them, else as the flow said it. */
function useSaid(): (said: string, known: MessageData | undefined) => string {
	const text = useMessageText();
	return (said, known) => (known === undefined ? said : text(known));
}

/** Why an attempt ended, as the person reads it: a flow's failure in their words (`failedWith` carries its text). */
function endingOf(message: MessageData, providerName: string): Failure {
	const why = message.params[0];
	return message.namespace === messages.namespace && message.key === "failedWith" && typeof why === "string"
		? failureOf(why, providerName)
		: { message, detail: undefined };
}

/** A step's number in a row's icon column, one component per number (made once, kept). */
const numbers = new Map<number, ComponentType>();
function numberIcon(n: number): ComponentType {
	let Icon = numbers.get(n);
	if (Icon === undefined) {
		const shown = n;
		Icon = () => <span className={styles.number}>{shown}</span>;
		numbers.set(n, Icon);
	}
	return Icon;
}

/** How many numbered rows a notice takes: an address one, a device code two (the code, then its address). */
function stepsOf(notice: Notice): number {
	return notice.type === "auth_url" ? 1 : notice.type === "device_code" ? 2 : 0;
}

/**
 * The attempt's steps as rows, numbered as they came: its notices, its question, its end. A note (information, an
 * address's instructions) the open question repeats shows once, as the question.
 */
function AttemptSteps({
	attempt,
	providerName,
	onAnswer,
	onRetry,
}: {
	readonly attempt: Attempt;
	readonly providerName: string;
	readonly onAnswer: (prompt: PromptId, value: string) => void;
	readonly onRetry: () => void;
}) {
	const { t } = useMessages(messages);
	const asking = attempt.status === "working" ? attempt.prompt : null;
	// Each notice's first number, in the order they came.
	let next = 1;
	const firsts = attempt.notices.map((notice) => {
		const first = next;
		next += stepsOf(notice);
		return first;
	});
	return (
		<div data-providers-attempt={attempt.status}>
			<RowList>
				{attempt.notices.map((notice, at) => (
					<NoticeRows
						first={firsts[at] ?? 1}
						// biome-ignore lint/suspicious/noArrayIndexKey: notices only ever append, so a place is a notice's identity.
						key={at}
						notice={notice}
						providerName={providerName}
						repeated={(note) => asking !== null && repeats(note, asking.message)}
					/>
				))}
				{asking === null ? null : (
					<PromptRows
						key={asking.prompt}
						n={next}
						onAnswer={onAnswer}
						prompt={asking}
						providerName={providerName}
					/>
				)}
				{attempt.status === "ended" ? (
					<>
						<EndingRows ending={endingOf(attempt.message, providerName)} />
						<ActionRow data={{ "data-providers-retry": "" }} label={t("tryAgain")} onChoose={onRetry} />
					</>
				) : null}
			</RowList>
			{/* Signing in, unless the flow's own progress says what it waits for. */}
			{attempt.status === "working" && asking === null && attempt.notices.at(-1)?.type !== "progress" ? (
				<RowNote>{t("working")}</RowNote>
			) : null}
			{attempt.status === "done" ? <RowNote data={{ "data-providers-done": "" }}>{t("done")}</RowNote> : null}
		</div>
	);
}

/** Why the attempt ended, in the failure line, and the flow's own words under it as a muted detail when kept. */
function EndingRows({ ending }: { readonly ending: Failure }) {
	const text = useMessageText();
	return (
		<li className={styles.note}>
			<ErrorLine text={text(ending.message)} />
			{ending.detail === undefined ? null : (
				<p className={styles.detail} data-providers-detail="">
					{ending.detail}
				</p>
			)}
		</li>
	);
}

/** Whether `question` repeats `note`: the same opening words up to the first stop (".", ",", ":", ";"), any case. */
function repeats(note: string, question: string): boolean {
	const opening = (said: string) =>
		said
			.toLowerCase()
			.split(/[.,:;!?]/)[0]
			?.trim() ?? "";
	return opening(note) !== "" && opening(note) === opening(question);
}

/** A muted note between the steps. */
function NoteRow({ children }: { readonly children: ReactNode }) {
	return (
		<li className={styles.note}>
			<RowNote>{children}</RowNote>
		</li>
	);
}

/**
 * One thing the flow told, as rows from number `first`: the provider's address (a row opening it in a new tab, its
 * instructions under it), a device code (its row with Copy, then the address's), information with its links, progress
 * (muted lines). A note `repeated` by the open question is left out.
 */
function NoticeRows({
	notice,
	providerName,
	first,
	repeated,
}: {
	readonly notice: Notice;
	readonly providerName: string;
	readonly first: number;
	readonly repeated: (note: string) => boolean;
}) {
	const { t } = useMessages(messages);
	const said = useSaid();
	const note = (text: string) => said(text, noteOf(text, providerName));
	switch (notice.type) {
		case "info":
			return repeated(notice.message) ? null : (
				<NoteRow>
					{note(notice.message)}
					{notice.links?.map(({ url, label }) => (
						<a className={styles.link} href={url} key={url} rel="noopener" target="_blank">
							{label ?? url}
						</a>
					))}
				</NoteRow>
			);
		case "auth_url":
			return (
				<>
					<StepLink
						data={{ "data-providers-open": "" }}
						label={t("openProvider", providerName)}
						n={first}
						url={notice.url}
					/>
					{notice.instructions === undefined || repeated(notice.instructions) ? null : (
						<NoteRow>{note(notice.instructions)}</NoteRow>
					)}
				</>
			);
		case "device_code":
			return (
				<>
					<ValueRow
						control={<CopyButton aria-label={t("copy")} copiedLabel={t("copied")} value={notice.userCode} />}
						Icon={numberIcon(first)}
						label={
							<code className={styles.code} data-providers-device-code>
								{notice.userCode}
							</code>
						}
					/>
					<StepLink
						data={{ "data-providers-verify": "" }}
						label={t("openProvider", providerName)}
						n={first + 1}
						url={notice.verificationUri}
					/>
				</>
			);
		case "progress":
			return <NoteRow>{note(notice.message)}</NoteRow>;
	}
}

/**
 * A step opening `url` in a new tab (never navigating the page): its number, its words in the link colour wrapping as
 * long as they are, an arrow after them. A link, not a script's `window.open`: it can be copied and opened as the
 * person likes, and opens in the browser in every host (docs/page.md, "Back and history").
 */
function StepLink({
	n,
	label,
	url,
	data,
}: {
	readonly n: number;
	readonly label: string;
	readonly url: string;
	readonly data: Readonly<Record<`data-${string}`, string>>;
}) {
	const StepNumber = numberIcon(n);
	return (
		<li className={styles.stepItem}>
			<a className={styles.step} href={url} rel="noopener" target="_blank" {...data}>
				<StepNumber />
				<span className={styles.stepLabel}>
					{label}
					<span aria-hidden className={styles.out}>
						↗
					</span>
				</span>
			</a>
		</li>
	);
}

/**
 * A question, number `n`: a choice its message then its options as rows (a tap answers); text, a secret (masked, with
 * Show) or a pasted code one block: its message as a muted line, the field across the width, then Continue (across
 * the width on a phone); Enter answers too (a secret never blank).
 */
function PromptRows({
	prompt,
	n,
	providerName,
	onAnswer,
}: {
	readonly prompt: Prompt;
	readonly n: number;
	readonly providerName: string;
	readonly onAnswer: (prompt: PromptId, value: string) => void;
}) {
	const { t } = useMessages(messages);
	const said = useSaid();
	const question = said(prompt.message, questionOf(prompt.message, providerName));
	const narrow = useNarrowViewport();
	const [value, setValue] = useState("");
	const [shown, setShown] = useState(false);
	const StepNumber = numberIcon(n);
	if (prompt.type === "select")
		return (
			<>
				<NoteRow>{question}</NoteRow>
				{prompt.options.map(({ option, label, description }) => (
					<ValueRow
						data={{ "data-providers-option": option }}
						key={option}
						label={said(label, optionOf(label, providerName))}
						onChoose={() => onAnswer(prompt.prompt, option)}
						value={description}
					/>
				))}
			</>
		);
	const secret = prompt.type === "secret";
	// The flow decides what a text answer may be (Copilot's blank enterprise address means github.com); a secret is
	// never blank.
	const ready = !secret || value.length > 0;
	return (
		<li className={styles.prompt} data-providers-question={prompt.type}>
			<span className={styles.promptNumber}>
				<StepNumber />
			</span>
			<form
				className={styles.promptBody}
				onSubmit={(event) => {
					event.preventDefault();
					if (ready) onAnswer(prompt.prompt, value);
				}}
			>
				<Text className={styles.promptMessage}>{question}</Text>
				<div className={styles.field}>
					<Input
						aria-label={question}
						autoComplete="off"
						autoFocus
						data-providers-prompt={prompt.type}
						onChange={(event) => setValue(event.currentTarget.value)}
						placeholder={prompt.placeholder}
						type={secret && !shown ? "password" : "text"}
						value={value}
					/>
					{secret ? (
						<Button
							data-providers-show
							density="compact"
							hierarchy="tertiary"
							onClick={() => setShown(!shown)}
							type="button"
						>
							{shown ? t("hide") : t("show")}
						</Button>
					) : null}
				</div>
				<Button
					className={narrow ? styles.wide : undefined}
					data-providers-submit
					disabled={!ready}
					hierarchy="secondary"
					type="submit"
				>
					{t("submit")}
				</Button>
			</form>
		</li>
	);
}
