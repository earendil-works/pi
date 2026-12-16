// The subagents' conversation commands (target §21, "Commands and keys"), handled by the view showing a session's
// conversations: the host renders `ConversationCommands` (`ConversationCommandsView`) inside its conversation opener
// (the session's own view, the coding app's frame), so the handlers sit in its command scope and act on the
// conversation it shows. Switch conversation… while the session has subagents (or one is shown): a page of its
// conversations, Main first, then the subagents as the bar orders them, ranked by the query, the one shown checked; a
// pick shows it through the host's `useOpenConversation`. Back to main conversation while a subagent's is shown.
// Archive subagent while the shown one is listed and the reader has the agent thing's Archive (the call the list and
// the breadcrumb make). All of it reads the agent thing's own lists (`subagents`, not archived; `conversations` for the
// main one's row, on the page alone), never the archived list, which stays behind the subagents list's fold. No default
// keys.

import type { FacetSelf, SessionId } from "@earendil-works/p4/v1";
import type { ConversationKey } from "@earendil-works/p4/v1/harness";
import { rankLabel } from "@earendil-works/p4/v1/mentions";
import {
	ArchiveIcon,
	ArrowBackIcon,
	CheckIcon,
	type Command,
	command,
	ForumIcon,
	useAction,
	useCommand,
	useMessages,
} from "@earendil-works/p4/v1/web";
import { CommandGroup, CommandItem, useCommandMenuQuery } from "@earendil-works/p4/v1/web/commands";
import { useSessionAgent } from "@earendil-works/p4/v1/web/sessions";
import { type OpenConversation, useOpenConversation } from "@earendil-works/p4/v1/web/transcript";
import { byWork } from "./agents.ts";
import type { ConversationCommandsProps } from "./contract.web.ts";
import { messages } from "./messages.ts";
import { subagentsPlugin } from "./plugin.ts";

/** Switch conversation…: a page of the session's conversations. */
export const SwitchConversation: Command = {
	id: subagentsPlugin.id("switch"),
	title: messages.message("switchConversation"),
	icon: ForumIcon,
};

/** Back to main conversation: from a subagent's. */
export const BackToMain: Command = {
	id: subagentsPlugin.id("main"),
	title: messages.message("backToMain"),
	icon: ArrowBackIcon,
};

/** Archive subagent: the one shown. */
export const ArchiveSubagent: Command = {
	id: subagentsPlugin.id("archive"),
	title: messages.message("archiveSubagent"),
	icon: ArchiveIcon,
};

/** Declares the conversation commands from the subagents plugin's web facet. */
export function conversationCommands(self: FacetSelf): void {
	command(self, SwitchConversation);
	command(self, BackToMain);
	command(self, ArchiveSubagent);
}

/** `ConversationCommands`' implementation: the handlers of one view (see the file's head). */
export function ConversationCommandsView({ session, conversation }: ConversationCommandsProps) {
	const hold = useSessionAgent(session, HANDLERS_READ);
	const open = useOpenConversation();
	const held = hold.kind === "ready" ? hold.held : undefined;
	const archiver = held?.can.archive;
	const action = useAction(archiver);
	// The main conversation, once A knows it (`null` until its first one is made).
	const main = held?.data.main ?? undefined;
	const rows = held?.data.subagents.rows;
	const shown = conversation ?? main;
	const subagent = main !== undefined && shown !== undefined && shown !== main;
	const switchable = open !== undefined && rows !== undefined && (rows.length > 0 || subagent);
	const listed = subagent && rows?.some((row) => row.conversation === shown) === true;
	useCommand(
		SwitchConversation,
		switchable ? () => ({ page: <Conversations open={open} session={session} shown={shown} /> }) : undefined,
	);
	useCommand(BackToMain, subagent && open !== undefined && main !== undefined ? () => open(main) : undefined);
	useCommand(
		ArchiveSubagent,
		archiver !== undefined && listed && shown !== undefined
			? () => action.run((ctx) => archiver.archiveAgent({ conversation: shown, archived: true }, ctx))
			: undefined,
	);
	return null;
}

/** What the handlers read of the agent thing: its subagents not archived, and which conversation is main. */
const HANDLERS_READ = ["subagents", "main"] as const;

/** What the page reads of it besides: its conversations, the main one's row among them (whether it works). */
const PAGE_READ = ["subagents", "conversations", "main"] as const;

/** The session's conversations matching the query, the one shown checked; a pick shows it in the view. */
function Conversations({
	session,
	shown,
	open,
}: {
	readonly session: SessionId;
	readonly shown: ConversationKey | undefined;
	readonly open: OpenConversation;
}) {
	const { t } = useMessages(messages);
	const query = useCommandMenuQuery();
	const hold = useSessionAgent(session, PAGE_READ);
	if (hold.kind !== "ready") return null;
	const { subagents, conversations, main } = hold.held.data;
	const mainRow = conversations.rows.find((row) => row.conversation === main);
	const listed = [
		...(main === null
			? []
			: [{ conversation: main, title: t("mainConversation"), busy: mainRow?.run.kind === "busy" }]),
		// In the bar's order: the running ones first, then the newest activity first.
		...byWork(subagents.rows).map((row) => ({
			conversation: row.conversation,
			title: row.name,
			busy: row.run.kind === "busy",
		})),
	];
	const ranked =
		query === ""
			? listed
			: listed
					.map((row) => ({ row, score: rankLabel(query, row.title) }))
					.filter(({ score }) => score > 0)
					.sort((a, b) => b.score - a.score)
					.map(({ row }) => row);
	return (
		<CommandGroup title={messages.message("conversations")}>
			{ranked.map((row) => (
				<CommandItem
					hint={row.busy ? t("working") : undefined}
					icon={row.conversation === shown ? CheckIcon : undefined}
					key={row.conversation}
					onPick={() => open(row.conversation)}
					title={row.title}
				/>
			))}
		</CommandGroup>
	);
}
