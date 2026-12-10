// The subagents' bar (`SubagentsBar`, target §9 "Subagents"; ERNDL-1428): above the main conversation's composer while
// the session has subagents not archived, one line: the running ones by name ("Running: reviewer, tests"; on a phone
// their count) and how many there are. A press opens their list (`agent-list.tsx`) in the one picker frame
// (`PickerShell`: a popover on a desktop, a sheet on a phone that Back closes first); a row opens its transcript in
// place of the main one (the host's `useOpenConversation`). All of it is A's, read on the server: the bar never wakes
// the session's worker.

import type { SessionId } from "@earendil-works/p4/v1";
import {
	ChevronRightIcon,
	PickerShell,
	SessionMark,
	useMessages,
	useNarrowViewport,
	useOpenConversation,
} from "@earendil-works/p4/v1/web";
import { AgentList, WORKING } from "./agent-list.tsx";
import { useAgents } from "./agents.ts";
import { messages } from "./messages.ts";
import styles from "./subagents.module.css";

/** The bar and its list for `session` (see the file's head). */
export function SubagentsBarView({ session }: { readonly session: SessionId }) {
	const { t } = useMessages(messages);
	const agents = useAgents(session);
	const open = useOpenConversation();
	const narrow = useNarrowViewport();
	if (agents === undefined || agents.subagents.length === 0) return null;
	const running = agents.subagents.filter(({ row }) => row.run.kind === "busy").map(({ name }) => name);
	return (
		<PickerShell
			align="start"
			data={{ "data-subagents-list": "" }}
			title={t("listTitle")}
			trigger={
				<button className={styles.bar} data-subagents-bar="" type="button">
					{running.length === 0 ? null : (
						<span className={styles.running} data-subagents-running="">
							<SessionMark row={WORKING} />
							<span className={styles.cut}>
								{narrow ? t("runningCount", running.length) : t("running", running.join(", "))}
							</span>
						</span>
					)}
					<span className={styles.count} data-subagents-count={agents.subagents.length}>
						{t("subagents", agents.subagents.length)}
					</span>
					<ChevronRightIcon className={styles.opens} />
				</button>
			}
		>
			{(close) => (
				<AgentList
					agents={agents}
					onOpen={(conversation) => {
						close();
						open?.(conversation);
					}}
					session={session}
				/>
			)}
		</PickerShell>
	);
}
