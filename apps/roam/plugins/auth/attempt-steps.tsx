// A sign-in attempt's steps as the sign-in form draws them, numbered as they come.
// The provider's address opens in a new tab, never navigating the page. Every text comes said by the server (`Said`):
// one of Auth's messages, rendered with the provider's name, or the flow's own words. No instructions: the default view
// holds the steps only. A device code is for typing on any device, so its address shows as text under its link, and on
// a desktop a QR code of it follows for a phone (the address with the code filled in, where the provider names one).

import { Button, CopyButton, Input, Text } from "@earendil-works/elanor-react";
import type { MessagesOf, Translator } from "@earendil-works/pi-roam/v1";
import {
	ActionRow,
	ErrorLine,
	RowList,
	RowNote,
	useMessages,
	useNarrowViewport,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { QrCode } from "@earendil-works/pi-roam/v1/web/things";
import { type ReactNode, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Attempt, Failure, Notice, Prompt, PromptId, Said } from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./sign-in-form.module.css";

/** Auth's texts in the page's language (`useMessages(messages).t`). */
type AuthTexts = Translator<(typeof messages)["namespace"], MessagesOf<typeof messages>>;

/** `said` as the person reads it, in `t`'s language: Auth's message naming `providerName`, or the flow's own words. */
export function saidText(said: Said, t: AuthTexts, providerName: string): string {
	return said.kind === "known" ? t(said.key, providerName) : said.text;
}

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
 * address the browser can't load, `unreachable` its host, asked as such), its end. An ended attempt offers Try again
 * the same way where its failure allows it and the attempt's choice of way was answered (`repeatable`), with Sign in
 * another way beside it; else Try again asks the way again.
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
	cancel,
}: {
	readonly cancel?: ReactNode;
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
	// When the prompt disappears, keep Tab at the next action. Never take focus from an edit or on resume.
	const result = useRef<HTMLDivElement>(null);
	const previous = useRef(attempt.status);
	useLayoutEffect(() => {
		const finished = previous.current === "working" && attempt.status === "done";
		previous.current = attempt.status;
		const node = result.current;
		if (!finished || !node) return;
		// Base UI restores focus to the dialog for one frame when the focused prompt goes away.
		const dialog = node.closest('[role="dialog"]');
		if (!dialog) return;
		const frame = requestAnimationFrame(() => {
			if (document.activeElement === dialog || document.activeElement === document.body) node.focus();
		});
		return () => cancelAnimationFrame(frame);
	}, [attempt.status]);
	const ending = attempt.status === "ended" ? attempt.failure : undefined;
	const progress = attempt.notices.findLast((notice) => notice.type === "progress");
	const said = progress?.type === "progress" ? saidText(progress.said, t, providerName) : undefined;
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
						cancel={cancel}
					/>
				)}
				{ending === undefined ? null : (
					<>
						<EndingRows ending={ending} providerName={providerName} />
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
			<div aria-live="polite" ref={result} tabIndex={attempt.status === "done" ? -1 : undefined}>
				{attempt.status === "working" && asking === null ? <RowNote>{status}</RowNote> : null}
				{attempt.status === "done" ? <RowNote data={{ "data-providers-done": "" }}>{t("done")}</RowNote> : null}
			</div>
		</div>
	);
}

/** Why the attempt ended, in the failure line, and pi-ai's words under it as a muted detail when kept. */
function EndingRows({ ending, providerName }: { readonly ending: Failure; readonly providerName: string }) {
	const { t } = useMessages(messages);
	return (
		<li className={styles.note}>
			<ErrorLine text={saidText(ending.said, t, providerName)} />
			{ending.detail === undefined ? null : (
				<p className={styles.detail} data-providers-detail="">
					{ending.detail}
				</p>
			)}
		</li>
	);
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
 * device code (its row with Copy, then the address's), information with its links; progress is the status line.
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
				<NoteRow>
					{saidText(notice.said, t, providerName)}
					{notice.links?.map(({ url, label }) => (
						<a className={styles.link} href={url} key={url} rel="noopener" target="_blank">
							{label ?? url}
						</a>
					))}
				</NoteRow>
			);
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

/** The most bytes a QR code holds (`qrCode`'s version 40 at level M), which throws for more. */
const QR_CODE_BYTES = 2331;

/**
 * A device code as steps from number `first`: its row with Copy, then the step opening the address it is entered at
 * (the address with the code filled in where the provider names one), that address under its words to type elsewhere;
 * on a desktop a QR code of it after them, for a phone.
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
	const narrow = useNarrowViewport();
	// A row's icon is a component: the code's number as one, made again only for another number.
	const Icon = useMemo(() => () => <StepNumber n={first} />, [first]);
	const opens = notice.verificationUriComplete ?? notice.verificationUri;
	// Any plugin's flow names the address: one too long for a QR code gets none, the address under the link stays.
	const scannable = !narrow && new TextEncoder().encode(opens).length <= QR_CODE_BYTES;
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
				address={shownAddress(notice.verificationUri)}
				data={{ "data-providers-verify": "" }}
				label={t("openProvider", providerName)}
				n={first + 1}
				url={opens}
			/>
			{scannable ? (
				<li className={styles.scan} data-providers-scan="">
					<QrCode label={t("scanLabel", providerName)} text={opens} />
					<span className={styles.scanText}>{t("scanOther")}</span>
				</li>
			) : null}
		</>
	);
}

/**
 * `url` as a person types it: without `https://` or a lone `/` path (`auth.openai.com/codex/device`); `http://` stays,
 * since a browser adds `https://` to what is typed. Any plugin's flow names it, so one that isn't a web address shows
 * as it came.
 */
function shownAddress(url: string): string {
	const parsed = URL.parse(url);
	if (parsed === null || (parsed.protocol !== "https:" && parsed.protocol !== "http:")) return url;
	const scheme = parsed.protocol === "http:" ? "http://" : "";
	const path = parsed.pathname === "/" && parsed.search === "" && parsed.hash === "" ? "" : parsed.pathname;
	return `${scheme}${parsed.host}${path}${parsed.search}${parsed.hash}`;
}

/**
 * A step opening `url` in a new tab (never navigating the page): its number, its words in the link colour wrapping as
 * long as they are, an arrow after them, and `address` under them where the person may type it elsewhere. A link, not a
 * script's `window.open`: it can be copied and opened as the person likes, and opens in the browser in every host
 * (docs/page.md, "Back and history").
 */
function StepLink({
	n,
	label,
	url,
	address,
	data,
}: {
	readonly n: number;
	readonly label: string;
	readonly url: string;
	readonly address?: string;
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
					{address === undefined ? null : (
						<span className={styles.address} data-providers-address="">
							{address}
						</span>
					)}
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
	cancel,
}: {
	readonly cancel: ReactNode;
	readonly prompt: Prompt;
	readonly n: number;
	readonly providerName: string;
	readonly unreachable: string | undefined;
	readonly pending: boolean;
	readonly onAnswer: (prompt: PromptId, value: string) => void;
}) {
	const { t } = useMessages(messages);
	const stranded = prompt.type === "manual_code" && unreachable !== undefined;
	const question = stranded ? t("pasteReturn", unreachable) : saidText(prompt.said, t, providerName);
	if (prompt.type === "select")
		return (
			<>
				<NoteRow>{question}</NoteRow>
				{prompt.options.map(({ option, label, description }) => (
					<ValueRow
						data={{ "data-providers-option": option }}
						key={option}
						label={saidText(label, t, providerName)}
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
				placeholder={prompt.placeholder}
				prompt={prompt}
				submit={stranded ? t("signIn") : undefined}
				cancel={cancel}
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
	cancel,
}: {
	readonly prompt: Exclude<Prompt, { readonly type: "select" }>;
	readonly cancel?: ReactNode;
	readonly message: string;
	readonly placeholder: string | undefined;
	readonly submit?: string;
	readonly pending: boolean;
	readonly onAnswer: (prompt: PromptId, value: string) => void;
}) {
	const { t } = useMessages(messages);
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
						className={styles.quiet}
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
			<FormActions secondary={cancel}>
				<Button
					data-providers-submit
					disabled={!ready || pending}
					hierarchy={cancel ? "primary" : "secondary"}
					type="submit"
				>
					{submit ?? t("submit")}
				</Button>
			</FormActions>
		</form>
	);
}

/** Tab order follows the layout: Cancel before the primary action on desktop, below it on a phone. */
export function FormActions({ secondary, children }: { readonly secondary?: ReactNode; readonly children: ReactNode }) {
	return useNarrowViewport() ? (
		<div className={styles.wide}>
			{children}
			{secondary}
		</div>
	) : (
		<div className={styles.buttons}>
			{secondary}
			{children}
		</div>
	);
}
