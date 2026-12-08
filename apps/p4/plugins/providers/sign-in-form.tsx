// The sign-in form (target §7, §15): one flow's sign-in on the person's own page, over
// `CredentialSignIn`. Each model provider kind's make step is this form for its flow (`signInMake`), and so is its
// Settings part's Sign in again. It picks the method (a segmented control when the flow offers more than one), starts
// the person's attempt (or resumes their running one of this flow and method, after a reload or on another device),
// shows the flow's steps (an address opened in a new tab, never navigating the page; a device code with its copy
// button; progress and notes) and each question as a field (text, a secret masked with a show toggle, a choice, a
// pasted code), and hands the finished attempt's id on. An ended attempt shows its message with Try again. Leaving the
// form while the attempt runs cancels it. The credential is never in the page.

import {
	Button,
	ButtonLink,
	CopyButton,
	Field,
	Input,
	SegmentedControl,
	Stack,
	Text,
} from "@earendil-works/elanor-react";
import { BACKGROUND_CONTEXT } from "@earendil-works/p4/v1";
import { type MakeProps, useAction, useHeld, useMessages, useMessageText, useWatch } from "@earendil-works/p4/v1/web";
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
 * The make form of the model provider kind whose flow is `flow` (signing in to `providerName`): the sheet's name, the
 * sign-in, and Make once the attempt is done.
 */
export function signInMake(
	flow: FlowName,
	providerName: string,
): ComponentType<MakeProps<{ readonly attempt: AttemptId }>> {
	return function SignInMake({ name, submit, blocked, onReady }) {
		const [done, setDone] = useState<AttemptId | undefined>(undefined);
		return (
			<Stack gap="small">
				{name}
				<SignInForm flow={flow} onDone={setDone} providerName={providerName} />
				<div>
					<Button
						data-providers-make=""
						disabled={done === undefined || blocked}
						onClick={() => done !== undefined && onReady({ attempt: done })}
					>
						{submit}
					</Button>
				</div>
			</Stack>
		);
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
		<Stack className={styles.form} data-providers-sign-in={flow} gap="small">
			{methods.length > 1 && chosen !== undefined ? (
				<Field.Root>
					<Field.Label>{t("method")}</Field.Label>
					<SegmentedControl.Root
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
				</Field.Root>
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
		</Stack>
	);
}

/** The attempt's steps: its notices, its question, its end. */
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
	return (
		<Stack data-providers-attempt={attempt.status} gap="small">
			{attempt.notices.map((notice, at) => (
				// biome-ignore lint/suspicious/noArrayIndexKey: notices only ever append, so a place is a notice's identity.
				<NoticeLine key={at} notice={notice} providerName={providerName} />
			))}
			{attempt.status === "working" && attempt.prompt !== null ? (
				<PromptField key={attempt.prompt.prompt} onAnswer={onAnswer} prompt={attempt.prompt} />
			) : null}
			{attempt.status === "working" && attempt.prompt === null ? <Text>{t("working")}</Text> : null}
			{attempt.status === "done" ? <Text data-providers-done>{t("done")}</Text> : null}
			{attempt.status === "ended" ? (
				<Stack align="start" gap="xSmall">
					<Text role="alert">{text(attempt.message)}</Text>
					<Button data-providers-retry hierarchy="secondary" onClick={onRetry}>
						{t("tryAgain")}
					</Button>
				</Stack>
			) : null}
		</Stack>
	);
}

/** One step the flow told: information (with its links), the provider's address, a device code, progress. */
function NoticeLine({ notice, providerName }: { readonly notice: Notice; readonly providerName: string }) {
	const { t } = useMessages(messages);
	switch (notice.type) {
		case "info":
			return (
				<Stack gap="xxSmall">
					<Text>{notice.message}</Text>
					{notice.links?.map(({ url, label }) => (
						<a href={url} key={url} rel="noopener" target="_blank">
							{label ?? url}
						</a>
					))}
				</Stack>
			);
		case "auth_url":
			return (
				<Stack align="start" gap="xxSmall">
					<ButtonLink data-providers-open href={notice.url} hierarchy="primary" rel="noopener" target="_blank">
						{t("openProvider", providerName)}
					</ButtonLink>
					{notice.instructions === undefined ? null : <Text>{notice.instructions}</Text>}
				</Stack>
			);
		case "device_code":
			return (
				<Stack gap="xxSmall">
					<Text>{t("deviceCode")}</Text>
					<Stack align="center" direction="row" gap="xSmall">
						<code className={styles.code} data-providers-device-code>
							{notice.userCode}
						</code>
						<CopyButton aria-label={t("copy")} copiedLabel={t("copied")} value={notice.userCode} />
					</Stack>
					<ButtonLink href={notice.verificationUri} hierarchy="secondary" rel="noopener" target="_blank">
						{t("openProvider", providerName)}
					</ButtonLink>
				</Stack>
			);
		case "progress":
			return <Text className={styles.progress}>{notice.message}</Text>;
	}
}

/** A question as a field with its submit: text, a secret (masked, with a show toggle), a choice, a pasted code. */
function PromptField({
	prompt,
	onAnswer,
}: {
	readonly prompt: Prompt;
	readonly onAnswer: (prompt: PromptId, value: string) => void;
}) {
	const { t } = useMessages(messages);
	const [value, setValue] = useState("");
	const [shown, setShown] = useState(false);
	if (prompt.type === "select") {
		return (
			<Field.Root>
				<Field.Label>{prompt.message}</Field.Label>
				<Stack align="start" gap="xxSmall">
					{prompt.options.map(({ option, label, description }) => (
						<Button
							data-providers-option={option}
							hierarchy="secondary"
							key={option}
							onClick={() => onAnswer(prompt.prompt, option)}
						>
							{description === undefined ? label : `${label}: ${description}`}
						</Button>
					))}
				</Stack>
			</Field.Root>
		);
	}
	const secret = prompt.type === "secret";
	return (
		<form
			className={styles.prompt}
			onSubmit={(event) => {
				event.preventDefault();
				// The flow decides what a text answer may be (Copilot's blank enterprise address means github.com); a secret is
				// never blank.
				if (!secret || value.length > 0) onAnswer(prompt.prompt, value);
			}}
		>
			<Field.Root>
				<Field.Label>{prompt.message}</Field.Label>
				<Stack align="center" direction="row" gap="xSmall">
					<Input
						autoComplete="off"
						autoFocus
						data-providers-prompt={prompt.type}
						onChange={(event) => setValue(event.currentTarget.value)}
						placeholder={prompt.placeholder}
						type={secret && !shown ? "password" : "text"}
						value={value}
					/>
					{secret ? (
						<Button data-providers-show hierarchy="tertiary" onClick={() => setShown(!shown)} type="button">
							{shown ? t("hide") : t("show")}
						</Button>
					) : null}
				</Stack>
			</Field.Root>
			<Button data-providers-submit disabled={secret && value.length === 0} hierarchy="primary" type="submit">
				{t("submit")}
			</Button>
		</form>
	);
}
