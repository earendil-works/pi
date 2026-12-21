// The subagents' command (target §21, "Commands and keys"), handled by the view showing a session: the host renders
// `ConversationCommands` (`ConversationCommandsView`) inside its conversation opener (the coding app's frame), so the
// handler sits in its command scope. Open subagent… while the session has subagents not archived: a page of them as the
// bar orders them, ranked by the query; a pick opens its tab through the host's `useOpenConversation`. It reads the
// agent thing's own list of subagents not archived. No default keys.

import type { FacetSelf, SessionId } from "@earendil-works/pi-roam/v1";
import { rankLabel } from "@earendil-works/pi-roam/v1/mentions";
import { type Command, command, ForumIcon, useCommand, useMessages } from "@earendil-works/pi-roam/v1/web";
import { CommandGroup, CommandItem, useCommandMenuQuery } from "@earendil-works/pi-roam/v1/web/commands";
import { useSessionAgent } from "@earendil-works/pi-roam/v1/web/sessions";
import { type OpenConversation, useOpenConversation } from "@earendil-works/pi-roam/v1/web/transcript";
import { byWork } from "./agents.ts";
import type { ConversationCommandsProps } from "./contract.web.ts";
import { messages } from "./messages.ts";
import { subagentsPlugin } from "./plugin.ts";

/** Open subagent…: a page of the session's subagents. */
export const OpenSubagent: Command = {
	id: subagentsPlugin.id("switch"),
	title: messages.message("openSubagent"),
	icon: ForumIcon,
};

/** Declares the command from the subagents plugin's web facet. */
export function conversationCommands(self: FacetSelf): void {
	command(self, OpenSubagent);
}

/** `ConversationCommands`' implementation: the handler of one view (see the file's head). */
export function ConversationCommandsView({ session }: ConversationCommandsProps) {
	const hold = useSessionAgent(session, READ);
	const open = useOpenConversation();
	const any = hold.kind === "ready" && hold.held.data.subagents.rows.length > 0;
	useCommand(
		OpenSubagent,
		open !== undefined && any ? () => ({ page: <Subagents open={open} session={session} /> }) : undefined,
	);
	return null;
}

/** What the handler and its page read of the agent thing: its subagents not archived. */
const READ = ["subagents"] as const;

/** The session's subagents matching the query; a pick opens its tab. */
function Subagents({ session, open }: { readonly session: SessionId; readonly open: OpenConversation }) {
	const { t } = useMessages(messages);
	const query = useCommandMenuQuery();
	const hold = useSessionAgent(session, READ);
	if (hold.kind !== "ready") return null;
	// In the bar's order: the running ones first, then the newest activity first.
	const listed = byWork(hold.held.data.subagents.rows);
	const ranked =
		query === ""
			? listed
			: listed
					.map((row) => ({ row, score: rankLabel(query, row.name) }))
					.filter(({ score }) => score > 0)
					.sort((a, b) => b.score - a.score)
					.map(({ row }) => row);
	return (
		<CommandGroup title={messages.message("listTitle")}>
			{ranked.map((row) => (
				<CommandItem
					hint={row.run.kind === "busy" ? t("working") : undefined}
					key={row.conversation}
					onPick={() => open(row.conversation)}
					title={row.name}
				/>
			))}
		</CommandGroup>
	);
}
