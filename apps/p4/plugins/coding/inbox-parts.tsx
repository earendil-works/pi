// Requester and place labels, feedback and timestamps shared by the Inbox views.

import { EmptyState } from "@earendil-works/elanor-react";
import { checkValue, type EpochMs, type RequestView } from "@earendil-works/p4/v1";
import { ConversationKey } from "@earendil-works/p4/v1/harness";
import { messages as transcriptMessages } from "@earendil-works/p4/v1/transcript";
import {
	ActionRow,
	ErrorLine,
	InboxIcon,
	PlugConnectIcon,
	RowList,
	SmartToyIcon,
	useLinks,
	useMessages,
} from "@earendil-works/p4/v1/web";
import { PersonInitial } from "@earendil-works/p4/v1/web/chrome";
import { usePlaceAt } from "@earendil-works/p4/v1/web/kit";
import { TimeAgo } from "@earendil-works/p4/v1/web/sessions";
import type { EntryId } from "@earendil-works/pi-durable";
import { type ReactNode, useCallback, useMemo } from "react";
import { codingRoute } from "./app-route.ts";
import styles from "./inbox.module.css";
import { messages } from "./messages.ts";
import { CodingApp } from "./plugin.ts";

/** Link only to a visible, committed conversation entry, in both the list and the detail. */
export function useConversationHref(origin: RequestView["conversation"]) {
	const links = useLinks();
	if (!origin) return undefined;
	const { key, entry, session } = origin;
	const conversation = Number(key);
	const id = Number(entry);
	// Both values arrive as decimal strings. Reject conversions that could address a different entry.
	if (
		checkValue(ConversationKey, key) !== undefined ||
		!Number.isSafeInteger(conversation) ||
		conversation < 1 ||
		String(conversation) !== key ||
		!Number.isSafeInteger(id) ||
		id < 1 ||
		String(id) !== entry
	)
		return undefined;
	const piece = codingRoute.format({ kind: "message", conversation: key as ConversationKey, entry: id as EntryId });
	return links.href({ kind: "workspace", workspace: session }, { kind: "app", app: CodingApp, piece });
}

/** Name Global as Settings does. A nested request already carries the visible path to its workspace. */
export function useInboxPlace() {
	const placeAt = usePlaceAt();
	return useCallback((row: RequestView) => placeAt(row.workspace, row.place.replace(/^Root › /, "")), [placeAt]);
}

const AGENT_SUFFIX = "'s agent";

/** Keep the same mark and short name in the list and the detail. */
export function useInboxAsker({ asker, conversation }: Pick<RequestView, "asker" | "conversation">) {
	const { t } = useMessages(transcriptMessages);
	const { t: label } = useMessages(messages);
	// The server includes the session name in the agent label only when the viewer may see it.
	const sessionName = asker.endsWith(AGENT_SUFFIX) ? asker.slice(0, -AGENT_SUFFIX.length) : undefined;
	const agent = conversation !== undefined || asker === "Agent" || sessionName !== undefined;
	return useMemo(() => {
		if (agent) return { Icon: AgentIcon, name: t("anAgent"), sessionName };
		if (asker === "Plugin") return { Icon: PluginIcon, name: label("inboxPlugin") };
		return { Icon: () => <PersonInitial name={asker} />, name: asker };
	}, [agent, asker, sessionName, t, label]);
}

function AgentIcon() {
	return <SmartToyIcon aria-hidden="true" className={styles.mark} data-coding-inbox-agent="" />;
}

function PluginIcon() {
	return <PlugConnectIcon aria-hidden="true" className={styles.mark} data-coding-inbox-plugin="" />;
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

/** The same empty state after the last request clears in the list, pane or drawer. */
export function NoRequests() {
	const { t } = useMessages(messages);
	return (
		<div data-coding-inbox-empty="">
			<InboxEmpty icon={<InboxIcon />}>{t("inboxEmpty")}</InboxEmpty>
		</div>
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
