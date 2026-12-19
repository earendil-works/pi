// The same live request and form in an entry and its full answering sheet.

import { Button, Card, Chip, Heading, Notice, Stack, Text } from "@earendil-works/elanor-react";
import { checkValue, type RequestView, type Static } from "@earendil-works/p4/v1";
import {
	type ChoiceFormProps,
	type RequestCard,
	RequestSheet,
	SheetFrame,
	useMessages,
	useMessageText,
	useNames,
	useRequest,
	useSheet,
	useWorkspace,
} from "@earendil-works/p4/v1/web";
import { AskRole } from "@earendil-works/p4/v1/web/kit";
import { type ComponentProps, type ReactNode, useRef } from "react";
import { useHeightMotion } from "./card-motion.ts";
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

function StatusChip({
	status,
	waiting,
	render,
}: {
	readonly status: keyof typeof statusMessage;
	readonly waiting: string | undefined;
	readonly render?: ComponentProps<typeof Chip.Root>["render"];
}) {
	const { t } = useMessages(page);
	const label = status === "open" ? waiting?.trim() : undefined;
	return (
		<Chip.Root
			density="compact"
			render={render}
			semantic={
				status === "open" ? "warning" : status === "resolved" || status === "answered" ? "positive" : "neutral"
			}
			variant="soft"
		>
			<Chip.Label>{label && label !== defaultWaiting ? label : t(statusMessage[status])}</Chip.Label>
		</Chip.Root>
	);
}

export function RequestCardView({ request, at }: ComponentProps<typeof RequestCard>) {
	const { t } = useMessages(page);
	const state = useRequest(request, { at });
	const sheet = useSheet();
	const { title, icon: Icon } = state;
	const text = useMessageText();
	const label = title === undefined ? t("requestTitle") : typeof title === "string" ? title : text(title);
	// The previous read stays while the request is read again, so the card keeps its size.
	const shown = state.shown?.available ? state.shown : undefined;
	const status = shown?.outcome?.kind ?? "open";
	const card = useRef<HTMLDivElement>(null);
	const body = useRef<HTMLDivElement>(null);
	useHeightMotion(card, body);
	const icon = shown && Icon && (
		<span aria-hidden="true" className={styles.icon}>
			<Icon />
		</span>
	);
	return (
		<Card ref={card} className={styles.card} data-reveal-border="" padded={false}>
			<div ref={body} className={styles.body}>
				<Stack align="center" direction="row" gap="auto" wrap="wrap">
					<Stack align="center" direction="row" gap="small">
						{icon}
						<Text className={styles.label} render={<span />}>
							{shown ? label : t("requestAsked")}
							{shown && shown.workspace !== at.session && ` · ${shown.place.replace(/^Root › /, "")}`}
						</Text>
					</Stack>
					{shown && <StatusChip status={status} waiting={shown.waiting} />}
				</Stack>
				{shown && (
					<>
						<Heading className={styles.words} level={3} size={5}>
							{state.renderDescription(shown)}
						</Heading>
						<RoleBeneficiary view={shown} />
						{shown.why === "" ? null : <Text className={styles.reason}>{shown.why}</Text>}
						<RoleDecision view={shown} />
					</>
				)}
				{state.renderForm(() => sheet.open("request"))}
			</div>
			{sheet.isOpen("request") ? (
				<SheetTitleIcon.Provider value={icon}>
					<SheetFrame title={label} onClose={sheet.close}>
						<Stack align="stretch">
							<RequestSheet state={state} />
						</Stack>
					</SheetFrame>
				</SheetTitleIcon.Provider>
			) : null}
		</Card>
	);
}

function sheetStatus({ view, canAnswer }: ReturnType<typeof useRequest>): keyof typeof statusMessage {
	const outcome = view?.outcome?.kind;
	if (outcome === "expired" || outcome === "closed" || outcome === "declined") return outcome;
	if (view?.youDeclined) return "declined";
	if (view?.youAnswered) return "answered";
	if (outcome === "resolved") return "settled";
	return canAnswer ? "open" : "readOnly";
}

export function RequestSheetView({ state, requester, navigation }: ComponentProps<typeof RequestSheet>) {
	const { t } = useMessages(page);
	const { view } = state;
	const status = sheetStatus(state);
	// The Inbox supplies its own requester row. In the transcript the card already shows the waiting label.
	const showStatus = requester !== undefined || status !== "open";

	return (
		<>
			{view === undefined ? (
				<output>{t(state.failed || state.unavailable ? "notAvailable" : "requestLoading")}</output>
			) : (
				<header className={styles.detailHeader}>
					<div className={styles.detailTitle}>
						<Heading level={2} size={4}>
							{state.renderDescription(view)}
						</Heading>
						{showStatus && <StatusChip status={status} waiting={view.waiting} render={<output />} />}
					</div>

					{requester ?? (
						<Text className={styles.reason}>
							{view.conversation ? t("requestAgent") : view.asker} · {view.place.replace(/^Root › /, "")}
						</Text>
					)}
					<RoleBeneficiary view={view} />
					{view.why === "" ? null : <Text className={styles.words}>{view.why}</Text>}
					<RoleDecision view={view} />
					{navigation}
				</header>
			)}
			{view?.available && !state.supported && <Text>{t("requestOtherType")}</Text>}
			{state.renderForm()}
		</>
	);
}

function RoleBeneficiary({ view }: { readonly view: RequestView }) {
	const { t } = useMessages(page);
	if (view.type !== AskRole.name || !view.available) return null;
	// Use the current authorized label, not a session lookup or the form's retained draft.
	return (
		<Text className={styles.words} data-role-request-beneficiary="">
			{view.asker === "Agent" ? t("requestRoleBeneficiaryHidden") : t("requestRoleBeneficiary", view.asker)}
		</Text>
	);
}

function RoleDecision({ view }: { readonly view: RequestView }) {
	const { t } = useMessages(page);
	if (view.type !== AskRole.name || !view.available) return null;
	if (view.outcome === null) return <Text className={styles.reason}>{t("requestRoleElectorate")}</Text>;
	if (view.outcome.kind !== "resolved" || checkValue(AskRole.answer, view.outcome.result) !== undefined) return null;
	// The server only projects the actual grant to readers with Share where it was given.
	const grant = view.outcome.result as Static<typeof AskRole.answer>;
	const respondent = view.answers?.find(({ answer }) => answer !== null)?.name;
	return <RoleApproved grant={grant} respondent={respondent} at={view.outcome.at} />;
}

const INFO = ["info"] as const;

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

export function ChoiceFormView({ choices, pending, canAnswer, refreshing, answer, decline, failed }: ChoiceFormProps) {
	const { t } = useMessages(page);
	// On a revision the buttons stay, off until the fresh read.
	if (!canAnswer && !refreshing) return null;
	const labels = choiceLabels(
		choices.map(({ label }) =>
			label === undefined
				? t("requestAllow")
				: typeof label === "boolean"
					? t(label ? "requestYes" : "requestNo")
					: label,
		),
		t("requestDecline"),
	);
	return (
		<>
			{failed && <ResponseError />}
			<RequestActions pending={pending || !canAnswer} decline={decline}>
				{choices.map(({ value }, index) => (
					<Button key={JSON.stringify(value)} disabled={pending || !canAnswer} onClick={() => void answer(value)}>
						{labels[index]}
					</Button>
				))}
			</RequestActions>
		</>
	);
}
