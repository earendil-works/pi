// The Session Info pane's data of one conversation, as stored: Durable's documents and conversation record, the
// session's agent thing as the server keeps it, and the conversation's entries newest first, each opening to its JSON.

import { Button, Text } from "@earendil-works/elanor-react";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { ErrorLine, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useSessionAgent } from "@earendil-works/pi-roam/v1/web/sessions";
import { useEffect, useState } from "react";
import styles from "./info.module.css";
import { type Debug, pageOf, useConversationDetail } from "./loads.ts";
import { messages } from "./messages.ts";
import type { Step } from "./own.ts";
import { Block, Fold, Json } from "./parts.tsx";
import { EntryJson } from "./trace-section.tsx";

/** The data of conversation `conversation` of session `session`. */
export function DataSection({
	session,
	conversation,
	debug,
	tick,
}: {
	readonly session: SessionId;
	readonly conversation: ConversationKey;
	readonly debug: Debug;
	readonly tick: number;
}) {
	const { t } = useMessages(messages);
	const { value, error } = useConversationDetail(debug, conversation, tick);
	return (
		<>
			<Block title={t("documents")}>
				{value === undefined ? (
					error === undefined ? (
						<Text className={styles.faded}>{t("loading")}</Text>
					) : (
						<ErrorLine text={error} />
					)
				) : (
					<>
						{Object.entries(value.docs).map(([kind, doc]) => (
							<Fold key={kind} title={<span className={styles.mono}>{kind}</span>}>
								{() => <Json value={doc} />}
							</Fold>
						))}
						<Fold title={t("record")}>{() => <Json value={value.record} />}</Fold>
					</>
				)}
			</Block>
			<AgentThing session={session} />
			<Entries conversation={conversation} debug={debug} />
		</>
	);
}

/** What the data section reads of the session's agent thing: its rows as the server keeps them. */
const AGENT_READ = ["main", "model", "location", "conversations", "settings"] as const;

/** The session's agent thing, its state as JSON. */
function AgentThing({ session }: { readonly session: SessionId }) {
	const { t } = useMessages(messages);
	const agent = useSessionAgent(session, AGENT_READ);
	if (agent.kind !== "ready") return null;
	const { main, model, location, conversations, settings } = agent.held.data;
	return (
		<Fold title={t("agentThing")}>
			{() => <Json value={{ main, model, location, conversations: conversations.rows, settings: settings.rows }} />}
		</Fold>
	);
}

/** The conversation's entries newest first, a page at a time, each opening to its JSON. */
function Entries({ conversation, debug }: { readonly conversation: ConversationKey; readonly debug: Debug }) {
	const { t } = useMessages(messages);
	const action = useAction(debug);
	const [loaded, setLoaded] = useState<{ readonly steps: readonly Step[]; readonly more: boolean } | undefined>(
		undefined,
	);
	useEffect(() => {
		let current = true;
		void action
			.overlap((ctx) => pageOf(debug, conversation, undefined, ctx))
			.then((answer) => {
				if (current && answer.kind === "done")
					setLoaded({ steps: [...answer.value.steps].reverse(), more: answer.value.more });
			});
		return () => {
			current = false;
		};
	}, [debug, conversation, action.overlap]);
	const more = async () => {
		const oldest = loaded?.steps.at(-1)?.entry;
		const answer = await action.run((ctx) => pageOf(debug, conversation, oldest, ctx));
		if (answer.kind === "done" && loaded !== undefined)
			setLoaded({ steps: [...loaded.steps, ...[...answer.value.steps].reverse()], more: answer.value.more });
	};
	return (
		<Block title={t("entries")}>
			{loaded === undefined ? (
				<Text className={styles.faded}>{t("loading")}</Text>
			) : (
				loaded.steps.map((step) => (
					<Fold
						end={<span className={styles.faded}>{step.messages.map((message) => message.role).join(", ")}</span>}
						key={step.entry}
						title={
							<span className={styles.mono}>
								#{step.entry} {step.kind}
							</span>
						}
					>
						{() => <EntryJson conversation={conversation} debug={debug} entry={step.entry} />}
					</Fold>
				))
			)}
			{loaded?.more === true ? (
				<Button
					className={styles.earlier}
					density="compact"
					hierarchy="tertiary"
					onClick={() => void more()}
					pending={action.pending}
				>
					{t("loadEarlier")}
				</Button>
			) : null}
			<ErrorLine text={action.error} />
		</Block>
	);
}
