// Stored references select a live card. The asking tools themselves have only call summaries. A settlement told to the
// agent is drawn as the input it is: the answer of the person who settled it, read live.

import { Card, Stack, Text } from "@earendil-works/elanor-react";
import {
	agentTool,
	checkValue,
	type FacetSelf,
	type JsonValue,
	type MessagesOf,
	obj,
	oneOf,
	opt,
	plugin,
	Question,
	type RequestId,
	type Static,
	str,
	type Translator,
	Workspace,
} from "@earendil-works/pi-roam/v1";
import {
	type EntryRecord,
	ReplyIcon,
	RequestCard,
	type RequestSettlement,
	useMessages,
	useRequest,
} from "@earendil-works/pi-roam/v1/web";
import { AskElevation, AskRole } from "@earendil-works/pi-roam/v1/web/kit";
import { type ReactNode, use } from "react";
import { sentAtOf } from "./content.ts";
import { type EntryRendererProps, entryRenderer, toolCard } from "./contract.web.ts";
import { messages } from "./messages.ts";
import styles from "./request-entries.module.css";
import { UserMessage } from "./rows/user-row.tsx";
import { SendersContext, senderOf } from "./senders.ts";

// The sessions worker writes these entry kinds under pi.things, regardless of which facet draws them.
const things = plugin("pi.things");

const requestFields = { request: str<RequestId>({ min: 1 }), toolCall: str({ min: 1, max: 400 }) };
const StoredAsk = obj(requestFields);
const Status = oneOf("resolved", "declined", "expired", "closed");
const StoredReply = obj({ ...requestFields, status: Status, answer: opt(Question.answer) });
const StoredStatus = obj({ request: requestFields.request, status: Status });
// An elevation's end as the sessions worker stores it: where it held, why it ended, who took it back (a name).
const StoredElevationEnd = obj({
	kind: oneOf("elevation"),
	place: str(),
	why: oneOf("expired", "taken-back", "removed"),
	by: opt(str()),
});

/** Register the stored entries and the asking tools' call summaries. */
export function requestEntries(self: FacetSelf): void {
	entryRenderer(self, things.entry<JsonValue>("request"), RequestEntry);
	entryRenderer(self, things.entry<JsonValue>("reply"), QuestionReply);
	entryRenderer(self, things.entry<JsonValue>("request-status"), RequestStatus);
	entryRenderer(self, things.entry<JsonValue>("elevation-ended"), ElevationEnded);
	for (const [tool, described, running] of [
		["ask", "questionAsked", "questionAsking"],
		["ask_elevation", "elevationAsked", "elevationAsking"],
		["drop_elevation", "elevationDropped", "elevationDropping"],
		["request", "thingRequested", "thingRequesting"],
	] as const) {
		toolCard(self, agentTool(Workspace.name, tool), {
			describe: () => ({ kind: "tool", verb: messages.message(described) }),
			running: () => ({ kind: "tool", verb: messages.message(running) }),
			input: () => null,
			detail: () => null,
			callDetail: () => null,
		});
	}
}

function RequestEntry({ entry, session, conversation, committed }: EntryRendererProps<JsonValue>) {
	// Durable entries can contain arbitrary JSON, even for a registered kind.
	const ask = checkValue(StoredAsk, entry.data) === undefined ? (entry.data as Static<typeof StoredAsk>) : undefined;
	return (
		<RequestCard
			key={ask?.request}
			request={ask?.request}
			at={{ session, conversation, entry: committed?.id.toString() }}
		/>
	);
}

const questionStatus = {
	resolved: "questionResolved",
	declined: "questionDeclined",
	expired: "questionExpired",
	closed: "questionClosed",
} as const;

function QuestionReply({ entry, committed }: EntryRendererProps<JsonValue>) {
	const { t } = useMessages(messages);
	const reply =
		checkValue(StoredReply, entry.data) === undefined ? (entry.data as Static<typeof StoredReply>) : undefined;
	const answer = reply?.status === "resolved" ? reply.answer?.text : undefined;
	const label = answer === undefined && reply !== undefined ? questionStatus[reply.status] : "questionReply";
	return (
		<Settlement request={reply?.request} status={reply?.status} committed={committed} answer={answer}>
			<ReplyCard label={t(label)} answer={answer} />
		</Settlement>
	);
}

const requestStatus = {
	resolved: "requestStatusResolved",
	declined: "requestStatusDeclined",
	expired: "requestStatusExpired",
	closed: "requestStatusClosed",
} as const;

function RequestStatus({ entry, committed }: EntryRendererProps<JsonValue>) {
	const { t } = useMessages(messages);
	const reply =
		checkValue(StoredStatus, entry.data) === undefined ? (entry.data as Static<typeof StoredStatus>) : undefined;
	return (
		<Settlement request={reply?.request} status={reply?.status} committed={committed}>
			<ReplyCard label={t(reply === undefined ? "requestReply" : requestStatus[reply.status])} />
		</Settlement>
	);
}

/** A line with no words. */
const BLANK = "\u00a0";

/**
 * A request's settlement told to the agent: the input that starts its next turn, so drawn as one. Read live: a person's
 * answer or decline as their message ("Yes", "Option A", "Declined"), what it settled under it; an expiry or a closing,
 * or an answer of several people, as a reply line with what it was about. While it loads, an answer or decline is the
 * reader's bubble, empty: most are one person's, and theirs. A reader who can't read the request: `stored`, the entry's
 * own words; an answer the read doesn't show (its tally hidden): the entry's.
 */
function Settlement({
	request,
	status,
	committed,
	answer,
	children: stored,
}: {
	readonly request: RequestId | undefined;
	readonly status: Static<typeof Status> | undefined;
	readonly committed: EntryRecord | undefined;
	/** The answer text the entry itself carries (Question's checked answer): when the read holds no result. */
	readonly answer?: string | undefined;
	readonly children: ReactNode;
}) {
	const { t } = useMessages(messages);
	const senders = use(SendersContext);
	const state = useRequest(request);
	const view = state.shown?.available ? state.shown : undefined;
	const { settled } = state;
	const sentAt = committed === undefined ? undefined : sentAtOf(committed);
	const loading = state.shown === undefined && !state.unavailable && !state.failed;
	if (loading && (status === "resolved" || status === "declined"))
		// Blank words and footer keep the height the read's words take.
		return <UserMessage sender={{ kind: "reader" }} text={BLANK} footer={BLANK} sentAt={sentAt} />;
	if (view === undefined || settled === undefined) return stored;
	// A role or elevation resolved is one granted: approved, whatever its form answered.
	const granted = settled.kind === "resolved" && (view.type === AskRole.name || view.type === AskElevation.name);
	const words = granted
		? t("settledApproved")
		: settled.kind === "resolved" && settled.answer === undefined && answer !== undefined
			? answer
			: settledWords(settled, t);
	if (settled.by === undefined) return <ReplyCard label={words} answer={view.description} />;
	return (
		<UserMessage
			sender={senderOf({ kind: "person", ...settled.by }, senders)}
			text={words}
			footer={view.description}
			sentAt={sentAt}
		/>
	);
}

/** A settlement's words: what was answered (a choice's label, the text written), else how it ended. */
function settledWords(
	settled: RequestSettlement,
	t: Translator<(typeof messages)["namespace"], MessagesOf<typeof messages>>,
): string {
	const { answer } = settled;
	if (settled.kind !== "resolved") return t(requestStatus[settled.kind]);
	if (answer === undefined) return t("settledAnswered");
	if (answer.kind === "text") return answer.text;
	return answer.label === undefined
		? t("answerAllow")
		: typeof answer.label === "boolean"
			? t(answer.label ? "answerYes" : "answerNo")
			: answer.label;
}

/** An elevation's end, told to the agents: where their Admin ended and why. */
function ElevationEnded({ entry }: { readonly entry: { readonly data: JsonValue } }) {
	const { t } = useMessages(messages);
	const ended =
		checkValue(StoredElevationEnd, entry.data) === undefined
			? (entry.data as Static<typeof StoredElevationEnd>)
			: undefined;
	if (ended === undefined) return <ReplyCard label={t("elevationEndedPlain")} />;
	const label =
		ended.why === "expired"
			? t("elevationExpired", ended.place)
			: ended.why === "removed"
				? t("elevationRemoved", ended.place)
				: ended.by === undefined
					? t("elevationTakenBack", ended.place)
					: t("elevationTakenBackBy", ended.place, ended.by);
	return <ReplyCard label={label} />;
}

function ReplyCard({ label, answer }: { readonly label: string; readonly answer?: string }) {
	return (
		<Card className={styles.card} data-reveal-border="" padded={false}>
			<Stack align="center" direction="row" gap="small">
				<ReplyIcon aria-hidden="true" className={styles.icon} />
				<Text className={styles.label} render={<span />}>
					{label}
				</Text>
			</Stack>
			{answer === undefined ? null : <Text className={styles.words}>{answer}</Text>}
		</Card>
	);
}
