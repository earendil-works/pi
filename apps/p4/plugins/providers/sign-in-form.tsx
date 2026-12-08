// The sign-in form (target §7, §15): one flow's sign-in on the person's own page, over `CredentialSignIn`, as rows.
// Each model provider kind's make step is this form for its flow (`signInMake`), and so is its Settings part's Sign in
// again. It picks the method (a segmented control for two, a pick row for more), starts the person's attempt (or
// resumes their running one of this flow and method, after a reload or on another device), and shows what the flow
// sends in the order it sends it, its steps numbered as they come: an address to open (a row opening it in a new tab,
// never navigating the page), a device code (its row with Copy, then the address), a question (a row with its field
// typed in place: text, a secret masked with Show, a pasted code; a choice as rows), progress and notes (muted lines,
// with their links). It hands the finished attempt's id on. An ended attempt shows its message with Try again. Leaving
// the form while the attempt runs cancels it. The credential is never in the page.

import { Button, CopyButton, SegmentedControl, Text } from "@earendil-works/elanor-react";
import { BACKGROUND_CONTEXT } from "@earendil-works/p4/v1";
import {
	ActionRow,
	InputRow,
	type MakeProps,
	PickRow,
	RowList,
	RowNote,
	useAction,
	useHeld,
	useMessages,
	useMessageText,
	useWatch,
	ValueRow,
} from "@earendil-works/p4/v1/web";
import { type ComponentType, useEffect, useRef, useState } from "react";
import {
	type Attempt,
	type AttemptId,
	CredentialSignIn,
	type FlowName,
	type Notice,
	type Prompt,
	type PromptId,
} from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./sign-in-form.module.css";

/** What the form needs: the flow, the provider's name (its address button), and where a finished attempt goes. */
export type SignInFormProps = {
	readonly flow: FlowName;
	readonly providerName: string;
	readonly onDone: (attempt: AttemptId) => void;
};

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
		useEffect(() =>
			onState(
				done === undefined
					? { kind: "missing", line: t("finishSignIn") }
					: { kind: "ready", input: { attempt: done } },
			),
		);
		return <SignInForm flow={flow} onDone={setDone} providerName={providerName} />;
	};
}

/** The form: see the file's head. */
export function SignInForm({ flow, providerName, onDone }: SignInFormProps) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const sign = useHeld(CredentialSignIn, {});
	const flows = useWatch(sign?.flows);
	const attempt = useWatch(sign?.attempt);
	const action = useAction();
	const methods = flows?.find((offered) => offered.flow === flow)?.methods;
	// The person's attempt of this flow, if any (a running one is resumed, whichever method it runs).
	const mine = attempt !== null && attempt !== undefined && attempt.flow === flow ? attempt : undefined;
	const [method, setMethod] = useState<string | undefined>(undefined);
	const chosen = method ?? mine?.method ?? methods?.[0]?.method;
	const start = (next: string) => {
		setMethod(next);
		if (sign !== undefined) action.run((ctx) => sign.start({ flow, method: next }, ctx));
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
		action.run((ctx) => sign.start({ flow, method: chosen }, ctx));
	}, [sign, chosen, attempt, mine, flow, action]);
	const handed = useRef<AttemptId | undefined>(undefined);
	useEffect(() => {
		if (mine?.status !== "done" || handed.current === mine.attempt) return;
		handed.current = mine.attempt;
		onDone(mine.attempt);
	}, [mine, onDone]);
	if (methods === undefined) return <Text>{flows === undefined ? t("working") : t("noSignIn")}</Text>;
	return (
		<div className={styles.form} data-providers-sign-in={flow}>
			{methods.length === 2 && chosen !== undefined ? (
				<div className={styles.methods}>
					<SegmentedControl.Root
						aria-label={t("method")}
						data-providers-method
						onValueChange={(values: string[]) => {
							const next = values[0];
							if (next !== undefined && next !== chosen) start(next);
						}}
						value={[chosen]}
					>
						{methods.map(({ method: id, label }) => (
							<SegmentedControl.Item data-providers-method-item={id} key={id} value={id}>
								{text(label)}
							</SegmentedControl.Item>
						))}
					</SegmentedControl.Root>
				</div>
			) : null}
			{methods.length > 2 && chosen !== undefined ? (
				<RowList>
					<PickRow
						data={{ "data-providers-method": "" }}
						label={t("method")}
						onPick={(next) => {
							if (next !== chosen) start(next);
						}}
						options={methods.map(({ method: id, label }) => ({ value: id, label: text(label) }))}
						value={chosen}
					/>
				</RowList>
			) : null}
			{mine === undefined || mine.method !== chosen ? null : (
				<AttemptSteps
					attempt={mine}
					onAnswer={(prompt, value) => action.run((ctx) => sign!.answer({ prompt, value }, ctx))}
					onRetry={() => start(mine.method)}
					providerName={providerName}
				/>
			)}
			{action.error === undefined ? null : (
				<Text className={styles.error} role="alert">
					{action.error}
				</Text>
			)}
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

/** The attempt's steps as rows, numbered as they came: its notices, its question, its end. */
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
					/>
				))}
				{attempt.status === "working" && attempt.prompt !== null ? (
					<PromptRows key={attempt.prompt.prompt} n={next} onAnswer={onAnswer} prompt={attempt.prompt} />
				) : null}
				{attempt.status === "ended" ? (
					<ActionRow data={{ "data-providers-retry": "" }} label={t("tryAgain")} onChoose={onRetry} />
				) : null}
			</RowList>
			{attempt.status === "working" && attempt.prompt === null ? <RowNote>{t("working")}</RowNote> : null}
			{attempt.status === "done" ? <RowNote data={{ "data-providers-done": "" }}>{t("done")}</RowNote> : null}
			{attempt.status === "ended" ? (
				<Text className={styles.error} role="alert">
					{text(attempt.message)}
				</Text>
			) : null}
		</div>
	);
}

/** Opens `url` in a new tab, never navigating the page. */
function openTab(url: string): void {
	window.open(url, "_blank", "noopener");
}

/**
 * One thing the flow told, as rows from number `first`: the provider's address (a row opening it), a device code (its
 * row with Copy, then the address's), information with its links, progress (muted lines).
 */
function NoticeRows({
	notice,
	providerName,
	first,
}: {
	readonly notice: Notice;
	readonly providerName: string;
	readonly first: number;
}) {
	const { t } = useMessages(messages);
	switch (notice.type) {
		case "info":
			return (
				<li className={styles.note}>
					<RowNote>
						{notice.message}
						{notice.links?.map(({ url, label }) => (
							<a className={styles.link} href={url} key={url} rel="noopener" target="_blank">
								{label ?? url}
							</a>
						))}
					</RowNote>
				</li>
			);
		case "auth_url":
			return (
				<>
					<ActionRow
						data={{ "data-providers-open": "" }}
						Icon={numberIcon(first)}
						label={t("openProvider", providerName)}
						onChoose={() => openTab(notice.url)}
					/>
					{notice.instructions === undefined ? null : (
						<li className={styles.note}>
							<RowNote>{notice.instructions}</RowNote>
						</li>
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
					<ActionRow
						Icon={numberIcon(first + 1)}
						label={t("openProvider", providerName)}
						onChoose={() => openTab(notice.verificationUri)}
					/>
				</>
			);
		case "progress":
			return (
				<li className={styles.note}>
					<RowNote>{notice.message}</RowNote>
				</li>
			);
	}
}

/**
 * A question as rows, number `n`: a choice its options as rows (a tap answers); text, a secret (masked, with Show) or
 * a pasted code its field typed in place, Enter answering (a secret never blank).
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
	const [value, setValue] = useState("");
	const [shown, setShown] = useState(false);
	if (prompt.type === "select")
		return (
			<>
				<li className={styles.note}>
					<RowNote>{prompt.message}</RowNote>
				</li>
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
	const answer = () => {
		if (!secret || value.length > 0) onAnswer(prompt.prompt, value);
	};
	return (
		<>
			<InputRow
				autoFocus
				data={{ "data-providers-prompt": prompt.type }}
				end={
					secret ? (
						<Button
							data-providers-show
							density="compact"
							hierarchy="tertiary"
							onClick={() => setShown(!shown)}
							type="button"
						>
							{shown ? t("hide") : t("show")}
						</Button>
					) : (
						<Button data-providers-submit density="compact" hierarchy="tertiary" onClick={answer} type="button">
							{t("submit")}
						</Button>
					)
				}
				Icon={numberIcon(n)}
				label={prompt.message}
				onChange={setValue}
				onSubmit={answer}
				placeholder={prompt.placeholder}
				secret={secret && !shown}
				value={value}
			/>
			{secret ? (
				<ActionRow
					data={{ "data-providers-submit": "" }}
					disabled={value.length === 0}
					label={t("submit")}
					onChoose={answer}
				/>
			) : null}
		</>
	);
}
