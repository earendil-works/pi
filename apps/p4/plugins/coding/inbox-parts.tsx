// Requester and place labels, feedback and timestamps shared by the Inbox views.

import { EmptyState } from "@earendil-works/elanor-react";
import type { EpochMs, RequestView } from "@earendil-works/p4/v1";
import { messages as transcriptMessages } from "@earendil-works/p4/v1/transcript";
import { ActionRow, ErrorLine, RowList, SmartToyIcon, useMessages } from "@earendil-works/p4/v1/web";
import { PersonInitial } from "@earendil-works/p4/v1/web/chrome";
import { usePlaceAt } from "@earendil-works/p4/v1/web/kit";
import { TimeAgo } from "@earendil-works/p4/v1/web/sessions";
import { type ReactNode, useCallback, useMemo } from "react";
import styles from "./inbox.module.css";
import { messages } from "./messages.ts";

/** Name Global as Settings does. A nested request already carries the visible path to its workspace. */
export function useInboxPlace() {
	const placeAt = usePlaceAt();
	return useCallback((row: RequestView) => placeAt(row.workspace, row.place.replace(/^Root › /, "")), [placeAt]);
}

const AGENT_SUFFIX = "'s agent";

/** Keep the same mark and short name in the list and the detail. */
export function useInboxAsker({ asker, conversation }: Pick<RequestView, "asker" | "conversation">) {
	const { t } = useMessages(transcriptMessages);
	// The server includes the session name in the agent label only when the viewer may see it.
	const sessionName = asker.endsWith(AGENT_SUFFIX) ? asker.slice(0, -AGENT_SUFFIX.length) : undefined;
	const agent = conversation !== undefined || asker === "Agent" || sessionName !== undefined;
	return useMemo(
		() =>
			agent
				? { Icon: AgentIcon, name: t("anAgent"), sessionName }
				: { Icon: () => <PersonInitial name={asker} />, name: asker },
		[agent, asker, sessionName, t],
	);
}

function AgentIcon() {
	return <SmartToyIcon aria-hidden="true" data-coding-inbox-agent="" />;
}

/** A read failure, with a retry row when the failed operation is available. */
export function InboxError({ children, onRetry }: { readonly children: string; readonly onRetry?: () => void }) {
	const { t } = useMessages(messages);
	return (
		<>
			<ErrorLine text={children} />
			{onRetry && (
				<RowList>
					<ActionRow label={t("inboxRetry")} onChoose={onRetry} />
				</RowList>
			)}
		</>
	);
}

/** An empty list or a request that is no longer available. */
export function InboxEmpty({ icon, children }: { readonly icon: ReactNode; readonly children: ReactNode }) {
	return (
		<EmptyState.Root>
			<EmptyState.Illustration>{icon}</EmptyState.Illustration>
			<EmptyState.Body>
				<EmptyState.Copy className={styles.emptyCopy}>
					<EmptyState.Title className={styles.emptyTitle} level={3}>
						{children}
					</EmptyState.Title>
				</EmptyState.Copy>
			</EmptyState.Body>
		</EmptyState.Root>
	);
}

/** Show the exact time on hover and the relative time in the row. */
export function RequestAge({ at }: { readonly at: EpochMs }) {
	const { t } = useMessages(messages);
	return (
		<time dateTime={new Date(at).toISOString()} title={t("inboxTime", at)}>
			<TimeAgo at={at} />
		</time>
	);
}
