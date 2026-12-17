// Stored references select a live card. The ask tool itself has only a call summary.

import { Card, Stack, Text } from "@earendil-works/elanor-react";
import {
	agentTool,
	checkValue,
	type FacetSelf,
	type JsonValue,
	obj,
	oneOf,
	opt,
	Question,
	type RequestId,
	type Static,
	str,
	Workspace,
} from "@earendil-works/p4/v1";
import { ReplyIcon, RequestCard, useMessages } from "@earendil-works/p4/v1/web";
import { type EntryRendererProps, entryRenderer, toolCard } from "@earendil-works/p4/v1/web/transcript";
import { page } from "./page-messages.ts";
import { thingsPlugin } from "./plugin.ts";
import styles from "./request-entries.module.css";

const requestFields = { request: str<RequestId>({ min: 1 }), toolCall: str({ min: 1, max: 400 }) };
const StoredAsk = obj(requestFields);
const StoredReply = obj({
	...requestFields,
	status: oneOf("resolved", "declined", "expired", "closed"),
	answer: opt(Question.answer),
});

/** Register the two stored entries and the ask tool's call summary. */
export function requestEntries(self: FacetSelf): void {
	entryRenderer(self, thingsPlugin.entry<JsonValue>("request"), RequestEntry);
	entryRenderer(self, thingsPlugin.entry<JsonValue>("reply"), QuestionReply);
	toolCard(self, agentTool(Workspace.name, "ask"), {
		describe: () => ({ kind: "tool", verb: page.message("questionAsked") }),
		running: () => ({ kind: "tool", verb: page.message("questionAsking") }),
		input: () => null,
		detail: () => null,
		callDetail: () => null,
	});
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
	const { t } = useMessages(page);
	const reply =
		checkValue(StoredReply, entry.data) === undefined ? (entry.data as Static<typeof StoredReply>) : undefined;
	const answer = reply?.status === "resolved" ? reply.answer?.text : undefined;
	const label = reply === undefined ? "questionReply" : questionStatus[reply.status];
	return (
		<Card className={styles.card}>
			<Stack align="center" direction="row" gap="small">
				<ReplyIcon aria-hidden="true" className={styles.icon} />
				<Text className={styles.label} render={<span />}>
					{answer === undefined ? t(label) : t("questionReply")}
				</Text>
			</Stack>
			{answer === undefined ? null : <Text className={styles.words}>{answer}</Text>}
		</Card>
	);
}
