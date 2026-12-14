// A sign-in attempt's steps as the sign-in form draws them (`sign-in-form.tsx`), numbered as they come: the provider's
// address (a row opening it in a new tab, never navigating the page), a device code (its row with Copy, then the
// address), the question the form asks in place (text, a secret masked with Show, a choice as rows, a pasted code off
// the default way), information with its links, and its end: why, in the person's words (pi-ai's failure as
// `pi-ai-texts.ts` says it, its text below where kept; another flow's in its own words), with Try again, which repeats
// the way this page answered where the failure lets it (an old or wrong paste, time running out), Sign in another way
// beside it; else Try again asks the way again. pi-ai's questions, choices and notes in the person's words (`said.ts`),
// a note that only repeats the step above left out. Where the browser can't come back to the flow's address
// (`unreachable`), the pasted address is the step after the provider's, in words saying which page to copy it from, its
// button Sign in. One status line under them while no question is asked here: the flow's last progress, else "Waiting
// for you to sign in…" once there is a page to sign in at, else "Signing in…". No instructions: the default view holds
// the steps only.

import { Button, CopyButton, Input, Text } from "@earendil-works/elanor-react";
import {
	ActionRow,
	ErrorLine,
	RowList,
	RowNote,
	useMessages,
	useMessageText,
	useNarrowViewport,
	ValueRow,
} from "@earendil-works/p4/v1/web";
import { type ReactNode, useMemo, useState } from "react";
import type { Attempt, Notice, Prompt, PromptId } from "./contract.ts";
import { messages } from "./messages.ts";
import { type Failure, failureOf, pastedOf, placeholderOf } from "./pi-ai-texts.ts";
import { useSaid } from "./said.ts";
import styles from "./sign-in-form.module.css";

/** Step `n`'s number, where a row's icon stands. */
function StepNumber({ n }: { readonly n: number }) {
	return <span className={styles.number}>{n}</span>;
}

/** How many numbered rows a notice takes: an address one, a device code two (the code, then its address). */
function stepsOf(notice: Notice): number {
	return notice.type === "auth_url" ? 1 : notice.type === "device_code" ? 2 : 0;
}

/**
 * The attempt's steps as rows, numbered as they came: its notices, the question asked in place (`asking`; a pasted
 * address the browser can't load, `unreachable` its host, asked as such), its end. A note the open question repeats
 * shows once, as the question. An ended attempt offers Try again the same way where its failure allows it and the
 * attempt's choice of way was answered here (`repeatable`), with Sign in another way beside it; else Try again asks the
 * way again.
 */
export function AttemptSteps({
	attempt,
	asking,
	providerName,
	repeatable,
	unreachable,
	pending,
	onAnswer,
	onRetry,
}: {
	readonly attempt: Attempt;
	readonly asking: Prompt | null;
	readonly providerName: string;
	readonly repeatable: boolean;
	readonly unreachable: string | undefined;
	/** Whether a call of the form's is out: the question takes no second answer meanwhile. */
	readonly pending: boolean;
	readonly onAnswer: (prompt: PromptId, value: string) => void;
	readonly onRetry: (again: Failure["retry"]) => void;
}) {
	const { t } = useMessages(messages);
	const { note } = useSaid(providerName);
	const ending = attempt.status === "ended" ? endingOf(attempt, providerName) : undefined;
	const progress = attempt.notices.findLast((notice) => notice.type === "progress");
	const said = progress?.type === "progress" ? note(progress.message) : undefined;
	const opened = attempt.notices.some((notice) => notice.type === "auth_url");
	const status = said ?? (opened ? t("waitingForYou") : t("working"));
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
						pending={pending}
						prompt={asking}
						providerName={providerName}
						unreachable={unreachable}
					/>
				)}
				{ending === undefined ? null : (
					<>
						<EndingRows ending={ending} />
						{ending.retry === "same" && repeatable ? (
							<>
								<ActionRow
									data={{ "data-providers-retry": "same" }}
									label={t("tryAgain")}
									onChoose={() => onRetry("same")}
								/>
								<ActionRow
									data={{ "data-providers-other-way": "" }}
									label={t("otherWay")}
									onChoose={() => onRetry("choose")}
								/>
							</>
						) : (
							<ActionRow
								data={{ "data-providers-retry": "choose" }}
								label={t("tryAgain")}
								onChoose={() => onRetry("choose")}
							/>
						)}
					</>
				)}
			</RowList>
			{attempt.status === "working" && asking === null ? <RowNote>{status}</RowNote> : null}
			{attempt.status === "done" ? <RowNote data={{ "data-providers-done": "" }}>{t("done")}</RowNote> : null}
		</div>
	);
}

/**
 * Why `attempt` ended, as the person reads it: pi-ai's failure (`failedPiAi`) in their words, said for what the flow
 * asked to paste, or as signing in to the provider failing where the server passed none of it or no rule takes it; any
 * other ending (a flow's own words among them, `failedWith`) as it is, Try again asking again.
 */
function endingOf(attempt: Extract<Attempt, { status: "ended" }>, providerName: string): Failure {
	const { message, notices } = attempt;
	const why = message.params[0];
	if (message.namespace !== messages.namespace || message.key !== "failedPiAi" || typeof why !== "string") {
		return { message, detail: undefined, retry: "choose" };
	}
	const notes = notices.flatMap((notice) =>
		notice.type === "auth_url" && notice.instructions !== undefined ? [notice.instructions] : [],
	);
	return (
		failureOf(why, providerName, pastedOf(notes)) ?? {
			message: messages.message("failedTo", providerName),
			detail: undefined,
			retry: "choose",
		}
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
 * One thing the flow told, as rows from number `first`: the provider's address (a row opening it in a new tab), a
 * device code (its row with Copy, then the address's), information with its links; progress is the status line. A
 * note `repeated` by the open question is left out.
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
	const { note } = useSaid(providerName);
	switch (notice.type) {
		case "info": {
			// A note the open question repeats, or one that only repeats the step above it, is left out.
			const said = repeated(notice.message) ? undefined : note(notice.message);
			return said === undefined ? null : (
				<NoteRow>
					{said}
					{notice.links?.map(({ url, label }) => (
						<a className={styles.link} href={url} key={url} rel="noopener" target="_blank">
							{label ?? url}
						</a>
					))}
				</NoteRow>
			);
		}
		case "auth_url":
			return (
				<StepLink
					data={{ "data-providers-open": "" }}
					label={t("openProvider", providerName)}
					n={first}
					url={notice.url}
				/>
			);
		case "device_code":
			return <DeviceCodeRows first={first} notice={notice} providerName={providerName} />;
		case "progress":
			return null;
	}
}

/**
 * A device code as steps from number `first`: its row with Copy, then the step opening the address it is entered at.
 */
function DeviceCodeRows({
	notice,
	providerName,
	first,
}: {
	readonly notice: Extract<Notice, { readonly type: "device_code" }>;
	readonly providerName: string;
	readonly first: number;
}) {
	const { t } = useMessages(messages);
	// A row's icon is a component: the code's number as one, made again only for another number.
	const Icon = useMemo(() => () => <StepNumber n={first} />, [first]);
	return (
		<>
			<ValueRow
				control={<CopyButton aria-label={t("copy")} copiedLabel={t("copied")} value={notice.userCode} />}
				Icon={Icon}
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
	return (
		<li className={styles.stepItem}>
			<a className={styles.step} href={url} rel="noopener" target="_blank" {...data}>
				<StepNumber n={n} />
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
 * A question, number `n`: a choice its message then its options as rows (a tap answers); else its `PromptField`; a
 * pasted address the browser can't load (`unreachable`, its host) says which page to copy it from, its button Sign in.
 */
function PromptRows({
	prompt,
	n,
	providerName,
	unreachable,
	pending,
	onAnswer,
}: {
	readonly prompt: Prompt;
	readonly n: number;
	readonly providerName: string;
	readonly unreachable: string | undefined;
	readonly pending: boolean;
	readonly onAnswer: (prompt: PromptId, value: string) => void;
}) {
	const { t } = useMessages(messages);
	const said = useSaid(providerName);
	const stranded = prompt.type === "manual_code" && unreachable !== undefined;
	const question = stranded ? t("pasteReturn", unreachable) : said.question(prompt.message);
	if (prompt.type === "select")
		return (
			<>
				<NoteRow>{question}</NoteRow>
				{prompt.options.map(({ option, label, description }) => (
					<ValueRow
						data={{ "data-providers-option": option }}
						key={option}
						label={said.option(label)}
						onChoose={pending ? undefined : () => onAnswer(prompt.prompt, option)}
						value={description}
					/>
				))}
			</>
		);
	return (
		<li className={styles.prompt} data-providers-question={prompt.type}>
			<span className={styles.promptNumber}>
				<StepNumber n={n} />
			</span>
			<PromptField
				message={question}
				onAnswer={onAnswer}
				pending={pending}
				placeholder={placeholderOf(prompt.message, prompt.placeholder)}
				prompt={prompt}
				submit={stranded ? t("signIn") : undefined}
			/>
		</li>
	);
}

/**
 * Text, a secret (masked, with Show) or a pasted code as one block: `message` as a muted line, the field across the
 * width (`placeholder` in it), then its button, `submit` or Continue (across the width on a phone); Enter answers too.
 * While an answer is out (`pending`) it takes no second one.
 */
export function PromptField({
	prompt,
	message,
	placeholder,
	submit,
	pending,
	onAnswer,
}: {
	readonly prompt: Exclude<Prompt, { readonly type: "select" }>;
	readonly message: string;
	readonly placeholder: string | undefined;
	readonly submit?: string;
	readonly pending: boolean;
	readonly onAnswer: (prompt: PromptId, value: string) => void;
}) {
	const { t } = useMessages(messages);
	const narrow = useNarrowViewport();
	const [value, setValue] = useState("");
	const [shown, setShown] = useState(false);
	const secret = prompt.type === "secret";
	// The flow decides what a text answer may be (Copilot's blank enterprise address means github.com); a secret or a
	// pasted code is never blank.
	const ready = prompt.type === "text" || value.trim() !== "";
	return (
		<form
			className={styles.promptBody}
			onSubmit={(event) => {
				event.preventDefault();
				if (ready && !pending) onAnswer(prompt.prompt, value);
			}}
		>
			<Text className={styles.promptMessage}>{message}</Text>
			<div className={styles.field}>
				<Input
					aria-label={message}
					autoComplete="off"
					autoFocus
					data-providers-prompt={prompt.type}
					onChange={(event) => setValue(event.currentTarget.value)}
					placeholder={placeholder}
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
				disabled={!ready || pending}
				hierarchy="secondary"
				type="submit"
			>
				{submit ?? t("submit")}
			</Button>
		</form>
	);
}
