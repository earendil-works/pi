// The sign-in form (target §7, §15; its token `SignInForm` is `contract.web.ts`'s, `/v1/web`): one flow's sign-in on
// the person's own page, over `CredentialSignIn`, as rows. Each model provider kind's make step is this form for its
// flow (`signInMake`), and so is its Settings part's Sign in again; another plugin's sign-in shows it through the token
// (an MCP server's, for that server). It picks the method (one choice row per method, the chosen one checked: their long names never fit a phone's
// segmented control),
// starts the person's attempt (or resumes their running one of this flow, thing and method, after a reload or on
// another device), and shows what the flow sends in the order it sends it, its steps numbered as they come: an address to open
// (a row opening it in a new tab, never navigating the page), a device code (its row with Copy, then the address), a
// question (a row with its field typed in place: text, a secret masked with Show, a pasted code; a choice as rows),
// progress and notes (muted lines, with their links). It hands the finished attempt's id on. An ended attempt shows
// its message with Try again. Leaving the form while the attempt runs cancels it. The credential is never in the page.

import { Button, CopyButton, Input, Text } from "@earendil-works/elanor-react";
import { BACKGROUND_CONTEXT, type Context } from "@earendil-works/p4/v1";
import {
	ActionRow,
	CheckIcon,
	ChoiceList,
	ChoiceRow,
	ErrorLine,
	type MakeProps,
	RowList,
	RowNote,
	useAction,
	useHeld,
	useMakeState,
	useMessages,
	useMessageText,
	useNarrowViewport,
	useWatch,
	ValueRow,
} from "@earendil-works/p4/v1/web";
import { type ComponentType, type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import {
	type Attempt,
	type AttemptId,
	CredentialSignIn,
	type FlowName,
	type Notice,
	type Prompt,
	type PromptId,
} from "./contract.ts";
import type { SignInFormProps } from "./contract.web.ts";
import { messages } from "./messages.ts";
import styles from "./sign-in-form.module.css";

/**
 * The make form of the model provider kind whose flow is `flow` (signing in to `providerName`): the sign-in; the
 * frame's Make is held, saying to finish signing in first, until the attempt is done.
 */
export function signInMake(
	flow: FlowName,
	providerName: string,
): ComponentType<MakeProps<{ readonly attempt: AttemptId }>> {
	return function SignInMake({ onState }) {
		const { t } = useMessages(messages);
		const [done, setDone] = useState<AttemptId | undefined>(undefined);
		useMakeState(
			onState,
			() =>
				done === undefined
					? { kind: "missing", line: t("finishSignIn") }
					: { kind: "ready", input: { attempt: done } },
			[done, t],
		);
		return <SignInFormView flow={flow} name={providerName} onDone={setDone} onUndone={() => setDone(undefined)} />;
	};
}

/** The form: see the file's head. */
export function SignInFormView({ flow, name: providerName, onDone, onUndone, forThing }: SignInFormProps) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const sign = useHeld(CredentialSignIn, {});
	const flows = useWatch(sign?.flows);
	const attempt = useWatch(sign?.attempt);
	const action = useAction();
	const methods = flows?.find((offered) => offered.flow === flow)?.methods;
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
								if (id !== chosen) start(id);
							}}
						/>
					))}
				</ChoiceList>
			) : null}
			{mine === undefined || mine.method !== chosen ? null : (
				<AttemptSteps
					attempt={mine}
					onAnswer={(prompt, value) => action.run((ctx) => sign!.answer({ prompt, value }, ctx))}
					onRetry={() => start(mine.method)}
					providerName={providerName}
				/>
			)}
			<ErrorLine text={action.error} />
		</div>
	);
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
	const text = useMessageText();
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
				{asking === null ? null : <PromptRows key={asking.prompt} n={next} onAnswer={onAnswer} prompt={asking} />}
				{attempt.status === "ended" ? (
					<>
						<li className={styles.note}>
							<ErrorLine text={text(attempt.message)} />
						</li>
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
	switch (notice.type) {
		case "info":
			return repeated(notice.message) ? null : (
				<NoteRow>
					{notice.message}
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
						<NoteRow>{notice.instructions}</NoteRow>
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
			return <NoteRow>{notice.message}</NoteRow>;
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
	onAnswer,
}: {
	readonly prompt: Prompt;
	readonly n: number;
	readonly onAnswer: (prompt: PromptId, value: string) => void;
}) {
	const { t } = useMessages(messages);
	const narrow = useNarrowViewport();
	const [value, setValue] = useState("");
	const [shown, setShown] = useState(false);
	const StepNumber = numberIcon(n);
	if (prompt.type === "select")
		return (
			<>
				<NoteRow>{prompt.message}</NoteRow>
				{prompt.options.map(({ option, label, description }) => (
					<ValueRow
						data={{ "data-providers-option": option }}
						key={option}
						label={label}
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
				<Text className={styles.promptMessage}>{prompt.message}</Text>
				<div className={styles.field}>
					<Input
						aria-label={prompt.message}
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
