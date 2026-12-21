// The same live request and form in an entry and its full answering sheet.

import { Button, Card, Chip, Heading, Notice, Stack, Text } from "@earendil-works/elanor-react";
import {
	checkValue,
	type MessagesOf,
	NO_TIME,
	type RequestView,
	type Static,
	type Translator,
} from "@earendil-works/pi-roam/v1";
import {
	type ChoiceFormProps,
	type RequestCard,
	type RequestSettlement,
	RequestSheet,
	SheetFrame,
	useMessages,
	useMessageText,
	useNames,
	useRequest,
	useSheet,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { AskElevation, AskRole, ElevationAnswer } from "@earendil-works/pi-roam/v1/web/kit";
import { type ComponentProps, type ReactNode, useLayoutEffect, useRef } from "react";
import { page, RUNG_WORD } from "./page-messages.ts";
import styles from "./request-card.module.css";
import { SheetTitleIcon } from "./sheet-frame.tsx";

const statusMessage = {
	open: "requestOpen",
	resolved: "requestResolved",
	declined: "requestDeclined",
	expired: "requestExpired",
	closed: "requestClosed",
	answered: "requestAnswered",
	settled: "requestSettled",
	readOnly: "requestReadOnly",
} as const;

// Request.read can send the default wording as plain text. Keep its translation in the reader's language.
const defaultWaiting = page.in(undefined)("requestOpen");

function RequestStatus({
	status,
	waiting,
	detail,
}: {
	readonly status: keyof typeof statusMessage;
	readonly waiting: string | undefined;
	readonly detail?: boolean;
}) {
	const { t } = useMessages(page);
	if (status === "open") {
		// The form already asks for an answer. Preserve a plugin's more specific instructions.
		const label = waiting?.trim();
		const custom = label && label !== defaultWaiting;
		if (detail && !custom) return null;
		return (
			<Text className={styles.reason} render={detail ? <output /> : <span />}>
				{custom ? label : t("requestOpen")}
			</Text>
		);
	}
	return (
		<Chip.Root
			density="compact"
			render={detail ? <output /> : undefined}
			semantic={status === "resolved" || status === "answered" ? "positive" : "neutral"}
			variant="soft"
		>
			<Chip.Label>{t(statusMessage[status])}</Chip.Label>
		</Chip.Root>
	);
}

export function RequestCardView({ request, at }: ComponentProps<typeof RequestCard>) {
	const { t } = useMessages(page);
	const state = useRequest(request, { at });
	const sheet = useSheet();
	// The last read stays shown while a reread is on its way (an answer just sent): no flash of the placeholder.
	const { shown: view, title, icon: Icon } = state;
	const reply = view?.youDeclined ? "declined" : view?.youAnswered ? "answered" : undefined;
	const replyAtOpen = useRef<typeof reply>(undefined);
	const openSheet = () => {
		replyAtOpen.current = reply;
		sheet.open("request");
	};
	// A request may stay open for other people or settle without a reply from this person.
	useLayoutEffect(() => {
		if (sheet.isOpen("request") && reply && reply !== replyAtOpen.current) sheet.close();
	}, [sheet, reply]);
	const text = useMessageText();
	const label = title === undefined ? t("requestTitle") : typeof title === "string" ? title : text(title);
	const shown = view?.available ? view : undefined;
	const status = shown?.outcome?.kind ?? "open";
	const icon = shown && Icon && (
		<span aria-hidden="true" className={styles.icon}>
			<Icon />
		</span>
	);
	return (
		<Card className={styles.card} data-reveal-border="" padded={false}>
			<Stack align="center" direction="row" gap="auto" wrap="wrap">
				<Stack align="center" direction="row" gap="small">
					{icon}
					<Text className={styles.label} render={<span />}>
						{shown ? label : t("requestAsked")}
						{shown && shown.workspace !== at.session && ` · ${shown.place.replace(/^Root › /, "")}`}
					</Text>
				</Stack>
				{shown && <RequestStatus status={status} waiting={shown.waiting} />}
			</Stack>
			{shown && (
				<RequestSummary view={shown} level={3}>
					{state.renderDescription(shown)}
				</RequestSummary>
			)}
			{shown && state.settled && <SettledLine type={shown.type} settled={state.settled} />}
			{state.renderForm(openSheet)}
			{sheet.isOpen("request") ? (
				<SheetTitleIcon.Provider value={icon}>
					<SheetFrame title={label} onClose={sheet.close}>
						<Stack align="stretch" gap="large">
							<RequestSheet state={state} />
						</Stack>
					</SheetFrame>
				</SheetTitleIcon.Provider>
			) : null}
		</Card>
	);
}

/**
 * Who settled a request and how, under its words: "Declined by Ada", "Ada answered: Yes", "Answered by Ada". A role or
 * elevation granted says it in its own decision line; an expiry or a closing only in the status chip.
 */
function SettledLine({ type, settled }: { readonly type: string; readonly settled: RequestSettlement }) {
	const { t } = useMessages(page);
	const grant = (type === AskRole.name || type === AskElevation.name) && settled.kind === "resolved";
	if (grant || settled.by === undefined) return null;
	const { name } = settled.by;
	const { answer } = settled;
	const words =
		settled.kind === "declined"
			? t("requestDeclinedBy", name)
			: settled.kind !== "resolved"
				? undefined
				: answer === undefined
					? t("requestAnsweredBy", name)
					: t("requestAnsweredWith", name, answerWords(answer, t));
	return words === undefined ? null : (
		<Text className={styles.reason} data-request-settled="">
			{words}
		</Text>
	);
}

/** An answer's words: a choice's button label (Yes, No, Allow, or its own), or the text written. */
function answerWords(
	answer: NonNullable<RequestSettlement["answer"]>,
	t: Translator<(typeof page)["namespace"], MessagesOf<typeof page>>,
): string {
	return answer.kind === "text" ? answer.text : choiceWords(answer.label, t);
}

/** A default form's choice's words: none is Allow, a boolean Yes or No, else its own label. The form's buttons too. */
function choiceWords(
	label: boolean | string | undefined,
	t: Translator<(typeof page)["namespace"], MessagesOf<typeof page>>,
): string {
	return label === undefined
		? t("requestAllow")
		: typeof label === "boolean"
			? t(label ? "requestYes" : "requestNo")
			: label;
}

function sheetStatus({
	view: fresh,
	shown: view,
	canAnswer,
}: ReturnType<typeof useRequest>): keyof typeof statusMessage {
	const outcome = view?.outcome?.kind;
	if (outcome === "expired" || outcome === "closed" || outcome === "declined") return outcome;
	if (view?.youDeclined) return "declined";
	if (view?.youAnswered) return "answered";
	if (outcome === "resolved") return "settled";
	// While a reread is on its way the last read's state stays: its actions only wait.
	return canAnswer || (fresh === undefined && view?.canAnswer === true) ? "open" : "readOnly";
}

export function RequestSheetView({ state, requester, navigation }: ComponentProps<typeof RequestSheet>) {
	const { t } = useMessages(page);
	// The last read stays shown while a reread is on its way; only the form waits for a fresh one.
	const { shown: view } = state;
	const status = sheetStatus(state);

	return (
		<>
			{view === undefined ? (
				<output>{t(state.failed || state.unavailable ? "notAvailable" : "requestLoading")}</output>
			) : (
				<header>
					<Stack align="start" gap="medium">
						{requester ?? (
							<Text className={styles.reason}>
								{view.conversation ? t("requestAgent") : view.asker} · {view.place.replace(/^Root › /, "")}
							</Text>
						)}
						<RequestSummary view={view} level={2}>
							{state.renderDescription(view)}
						</RequestSummary>
						{(requester !== undefined || status !== "open") && (
							<RequestStatus status={status} waiting={view.waiting} detail />
						)}
						{navigation}
					</Stack>
				</header>
			)}
			{view?.available && !state.supported && <Text>{t("requestOtherType")}</Text>}
			{state.renderForm()}
		</>
	);
}

function RequestSummary({
	view,
	level,
	children,
}: {
	readonly view: RequestView;
	readonly level: 2 | 3;
	readonly children: ReactNode;
}) {
	const { t } = useMessages(page);
	return (
		<>
			<Stack align="stretch" gap="xSmall">
				<Heading className={styles.words} level={level} size={5}>
					{children}
				</Heading>
				{view.why && <Text className={styles.reason}>{view.why}</Text>}
			</Stack>
			{view.type === AskElevation.name && view.available && (
				<Stack align="stretch" gap="xSmall">
					{/* Only the current authorized label may identify the agent receiving access. */}
					<Text className={styles.words} data-role-request-beneficiary="">
						{view.asker === "Agent"
							? t("requestElevationAsksHidden", view.place)
							: t("requestElevationAsks", view.asker, view.place)}
					</Text>
					<ElevationDecision view={view} />
				</Stack>
			)}
			{view.type === AskRole.name && view.available && (
				<Stack align="stretch" gap="xSmall">
					{/* Only the current authorized label may identify the agent receiving access. */}
					<Text className={styles.words} data-role-request-beneficiary="">
						{view.asker === "Agent" ? t("requestRoleBeneficiaryHidden") : t("requestRoleBeneficiary", view.asker)}
					</Text>
					<RoleDecision view={view} />
				</Stack>
			)}
		</>
	);
}

function RoleDecision({ view }: { readonly view: RequestView }) {
	const { t } = useMessages(page);
	if (view.outcome === null) return <Text className={styles.reason}>{t("requestRoleElectorate")}</Text>;
	if (view.outcome.kind !== "resolved" || checkValue(AskRole.answer, view.outcome.result) !== undefined) return null;
	// The server only projects the actual grant to readers with Share where it was given.
	const grant = view.outcome.result as Static<typeof AskRole.answer>;
	const respondent = view.answers?.find(({ answer }) => answer !== null)?.name;
	return <RoleApproved grant={grant} respondent={respondent} at={view.outcome.at} />;
}

function ElevationDecision({ view }: { readonly view: RequestView }) {
	const { t } = useMessages(page);
	if (view.outcome === null) return <Text className={styles.reason}>{t("requestRoleElectorate")}</Text>;
	if (view.outcome.kind !== "resolved" || checkValue(ElevationAnswer, view.outcome.result) !== undefined) return null;
	// The server only projects the actual grant to readers with Share where it was given.
	const grant = view.outcome.result as Static<typeof ElevationAnswer>;
	const respondent = view.answers?.find(({ answer }) => answer !== null)?.name;
	return <ElevationApproved grant={grant} respondent={respondent} />;
}

const INFO = ["info"] as const;

function ElevationApproved({
	grant,
	respondent,
}: {
	readonly grant: Static<typeof ElevationAnswer>;
	readonly respondent: string | undefined;
}) {
	const { t } = useMessages(page);
	const names = useNames();
	const hold = useWorkspace(grant.workspace, INFO);
	const info = hold.kind === "ready" ? hold.held.data.info : undefined;
	const place = info?.present ? names.place(info.kind, info.name) : "";
	const until = grant.until === NO_TIME ? null : grant.until;
	return <Text className={styles.reason}>{t("requestElevationApproved", place, respondent ?? "", until)}</Text>;
}

function RoleApproved({
	grant,
	respondent,
	at,
}: {
	readonly grant: Static<typeof AskRole.answer>;
	readonly respondent: string | undefined;
	readonly at: number;
}) {
	const { t } = useMessages(page);
	const names = useNames();
	const hold = useWorkspace(grant.workspace, INFO);
	const info = hold.kind === "ready" ? hold.held.data.info : undefined;
	const role = t(RUNG_WORD[grant.role]);
	const place = info?.present ? names.place(info.kind, info.name) : "";
	return <Text className={styles.reason}>{t("requestRoleApproved", role, place, respondent ?? "", at)}</Text>;
}

export function RequestActions({
	pending,
	decline,
	children,
}: {
	readonly pending: boolean;
	readonly decline: () => Promise<void>;
	readonly children: ReactNode;
}) {
	const { t } = useMessages(page);
	return (
		<Stack align="end">
			<Stack align="center" direction="row" gap="small" wrap="wrap">
				<Button type="button" disabled={pending} hierarchy="tertiary" onClick={() => void decline()}>
					{t("requestDecline")}
				</Button>
				{children}
			</Stack>
		</Stack>
	);
}

export function ResponseError({ children }: { readonly children?: ReactNode }) {
	const { t } = useMessages(page);
	return (
		<Notice.Root live={false} semantic="negative">
			<Notice.Icon />
			<Notice.Title role="alert">{children ?? t("requestSendFailed")}</Notice.Title>
		</Notice.Root>
	);
}

/** Preserve the exact submitted values even when whitespace collapses or a choice reads like the decline action. */
export function choiceLabels(labels: readonly string[], decline?: string): string[] {
	const seen = new Set<string>();
	const ambiguous = new Set(["", decline]);
	const words = labels.map((label) => label.trim().replace(/\s+/g, " "));
	for (const word of words) {
		if (seen.has(word)) ambiguous.add(word);
		seen.add(word);
	}
	return labels.map((label, index) =>
		ambiguous.has(words[index]) ? JSON.stringify(label).replaceAll(" ", "␠") : label,
	);
}

export function ChoiceFormView({ choices, pending, canAnswer, answer, decline, failed }: ChoiceFormProps) {
	const { t } = useMessages(page);
	if (!canAnswer) return null;
	// Put the affirmative action last while preserving the plugin's order for named choices.
	const yesNo = choices.length === 2 && choices[0]?.label === true && choices[1]?.label === false;
	const ordered = yesNo ? choices.toReversed() : choices;
	const labels = choiceLabels(
		ordered.map(({ label }) => choiceWords(label, t)),
		t("requestDecline"),
	);
	return (
		<>
			{failed && <ResponseError />}
			<RequestActions pending={pending} decline={decline}>
				{ordered.map(({ value, label }, index) => (
					<Button
						key={JSON.stringify(value)}
						disabled={pending}
						hierarchy={yesNo && label === false ? "secondary" : "primary"}
						onClick={() => void answer(value)}
					>
						{labels[index]}
					</Button>
				))}
			</RequestActions>
		</>
	);
}
