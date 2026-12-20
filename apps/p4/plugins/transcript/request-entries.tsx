// Stored references select a live card. The asking tools themselves have only call summaries.

import { Card, Stack, Text } from "@earendil-works/elanor-react";
import {
	agentTool,
	checkValue,
	type FacetSelf,
	type JsonValue,
	obj,
	oneOf,
	opt,
	plugin,
	Question,
	type RequestId,
	type Static,
	str,
	Workspace,
} from "@earendil-works/p4/v1";
import { ReplyIcon, RequestCard, useMessages } from "@earendil-works/p4/v1/web";
import { type EntryRendererProps, entryRenderer, toolCard } from "./contract.web.ts";
import { messages } from "./messages.ts";
import styles from "./request-entries.module.css";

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

function QuestionReply({ entry }: { readonly entry: { readonly data: JsonValue } }) {
	const { t } = useMessages(messages);
	const reply =
		checkValue(StoredReply, entry.data) === undefined ? (entry.data as Static<typeof StoredReply>) : undefined;
	const answer = reply?.status === "resolved" ? reply.answer?.text : undefined;
	const label = answer === undefined && reply !== undefined ? questionStatus[reply.status] : "questionReply";
	return <ReplyCard label={t(label)} answer={answer} />;
}

const requestStatus = {
	resolved: "requestStatusResolved",
	declined: "requestStatusDeclined",
	expired: "requestStatusExpired",
	closed: "requestStatusClosed",
} as const;

function RequestStatus({ entry }: { readonly entry: { readonly data: JsonValue } }) {
	const { t } = useMessages(messages);
	const reply =
		checkValue(StoredStatus, entry.data) === undefined ? (entry.data as Static<typeof StoredStatus>) : undefined;
	return <ReplyCard label={t(reply === undefined ? "requestReply" : requestStatus[reply.status])} />;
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
