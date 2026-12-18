// The subagent tools' cards (target §18 "Tool cards"), one per tool, for a script's nested calls.
// A spawn is a row of its own (`standalone`), its item card the subagent it started (Elanor's `FileCard`, as a shown
// thing's): its name, "Started", and a press opening the conversation the call resolved, in its tab (the host's opener,
// as the summary's list opens it). A running script's call has it in its details, a settled script's in the spawn's
// subject (a settled script keeps no details); a call with neither finds the subagent by its name, the one not
// archived that has it now. The other actions (send, answer, update, stop, archive) name their subagent in the
// run's line alone: a script archiving twelve put twelve rows under its line.

import { FileCard, IconButton, Tooltip } from "@earendil-works/elanor-react";
import type { SessionId } from "@earendil-works/p4/v1";
import type { ConversationKey } from "@earendil-works/p4/v1/harness";
import { OpenInFullIcon, SmartToyIcon, useMessages } from "@earendil-works/p4/v1/web";
import { useSessionAgent } from "@earendil-works/p4/v1/web/sessions";
import { type ItemCall, type ToolCard, useOpenConversation } from "@earendil-works/p4/v1/web/transcript";
import { wordsOf } from "./card-words.ts";
import { messages } from "./messages.ts";
import styles from "./subagents.module.css";

/** The card of the subagent tools but spawn (see the file's head): their run's line names the subagent. */
export const subagentCard: ToolCard = {
	describe: (call) => {
		const { verb, name } = wordsOf(call);
		return { kind: "agent", verb, object: name };
	},
	running: (call) => {
		const { verb, name, spawn } = wordsOf(call);
		return { kind: "agent", verb: spawn ? messages.message("spawning") : verb, object: name };
	},
	summary: (count) => ({ message: messages.message("calls", count), count }),
};

/** The spawn tool's card: a row of its own, its item the subagent it started (see the file's head). */
export const spawnCard: ToolCard = {
	...subagentCard,
	standalone: true,
	item: ({ call }) => <Spawned call={call} />,
};

/**
 * A spawn's row: the subagent it started as an item card, opening its tab where the host opens subagents and its
 * conversation is known: the call's details, else (a settled script's call) the subagent not archived that has its
 * name now; its name alone otherwise.
 */
function Spawned({ call }: { readonly call: ItemCall }) {
	const { name } = wordsOf(call);
	if (name === undefined) return null;
	const conversation = resolved(call);
	return conversation === undefined ? (
		<Named name={name} session={call.session} />
	) : (
		<SpawnedCard conversation={conversation} name={name} />
	);
}

/** A spawn's card whose call kept no conversation: the subagent now named `name` (names are unique among those not archived). */
function Named({ session, name }: { readonly session: SessionId; readonly name: string }) {
	const hold = useSessionAgent(session, NAMED_READ);
	const conversation =
		hold.kind === "ready" ? hold.held.data.subagents.rows.find((row) => row.name === name)?.conversation : undefined;
	return <SpawnedCard conversation={conversation} name={name} />;
}

/** The card of subagent `name`: opening `conversation` where it is known and the host opens subagents. */
function SpawnedCard({
	name,
	conversation,
}: {
	readonly name: string;
	readonly conversation: ConversationKey | undefined;
}) {
	const { t } = useMessages(messages);
	const label = t("openAgent", name);
	const open = useOpenConversation();
	const press = open === undefined || conversation === undefined ? undefined : () => open(conversation);
	return (
		<FileCard.Root className={styles.card} data-subagent-card={name}>
			<FileCard.Icon>
				<SmartToyIcon />
			</FileCard.Icon>
			<FileCard.Title render={press === undefined ? undefined : <button onClick={press} type="button" />}>
				{name}
			</FileCard.Title>
			<FileCard.Description>{t("itemStarted")}</FileCard.Description>
			{press === undefined ? null : (
				<FileCard.Actions>
					<Tooltip.Root>
						<Tooltip.Trigger
							render={
								<IconButton
									aria-label={label}
									data-subagent-card-open={name}
									hierarchy="tertiary"
									onClick={press}
								>
									<OpenInFullIcon />
								</IconButton>
							}
						/>
						<Tooltip.Portal>
							<Tooltip.Positioner>
								<Tooltip.Popup>{label}</Tooltip.Popup>
							</Tooltip.Positioner>
						</Tooltip.Portal>
					</Tooltip.Root>
				</FileCard.Actions>
			)}
		</FileCard.Root>
	);
}

/** What a spawn's card reads of A: its subagents not archived (one hold the page shares). */
const NAMED_READ = ["subagents"] as const;

/**
 * The conversation the call resolved: its subject's (a settled script's call keeps only that), else its result's
 * details' (a running script's); none while it runs.
 */
function resolved(call: ItemCall): ConversationKey | undefined {
	// Stored with the result: read as unknown.
	const kept = call.subject?.conversation;
	if (typeof kept === "string") return kept as ConversationKey;
	const conversation = (call.details as { readonly conversation?: unknown } | null | undefined)?.conversation;
	return typeof conversation === "string" ? (conversation as ConversationKey) : undefined;
}
