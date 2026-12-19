// Requester and place labels, feedback and timestamps shared by the Inbox views.

import { EmptyState, Text } from "@earendil-works/elanor-react";
import { checkValue, type EpochMs, type RequestView } from "@earendil-works/p4/v1";
import { ConversationKey } from "@earendil-works/p4/v1/harness";
import {
	ActionRow,
	ErrorLine,
	InboxIcon,
	PlugConnectIcon,
	RowList,
	useLinks,
	useMessages,
} from "@earendil-works/p4/v1/web";
import { PersonInitial } from "@earendil-works/p4/v1/web/chrome";
import { usePlaceAt } from "@earendil-works/p4/v1/web/kit";
import { TimeAgo } from "@earendil-works/p4/v1/web/sessions";
import type { EntryId } from "@earendil-works/pi-durable";
import { type ComponentType, type ReactNode, useCallback } from "react";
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

const AGENT_SUFFIX = "'s agent";
const SEPARATOR = " › ";

/** The visible origin of a request in the list and the detail. */
export type RequestSource = {
	readonly title: string;
	readonly session: string | undefined;
	readonly context: string;
	readonly by: string | undefined;
};

/** Use only the names in the current request. The asking session can differ from the target workspace. */
export function useInboxSource(): (row: RequestView) => RequestSource {
	const placeAt = usePlaceAt();
	return useCallback(
		({ workspace, place, asker }: RequestView) => {
			const path = placeAt(workspace, place.replace(/^Root › /, ""));
			const session = asker.endsWith(AGENT_SUFFIX) ? asker.slice(0, -AGENT_SUFFIX.length) : undefined;
			// With no visible asking session, lead with the most specific place in the visible path.
			const last = path.lastIndexOf(SEPARATOR);
			const title = session || (last < 0 ? path : path.slice(last + SEPARATOR.length));
			const suffix = SEPARATOR + title;
			// Global is implicit when there's a named session, just as it is in the session header.
			const context =
				place === "Root" || path === title ? "" : path.endsWith(suffix) ? path.slice(0, -suffix.length) : path;
			return { title, session, context, by: session !== undefined || asker === "Agent" ? undefined : asker };
		},
		[placeAt],
	);
}

/** The list and detail share the same source. Only a person or plugin needs a byline. */
export function InboxSource({
	source: { title, session, context, by },
	icon,
	id,
	time,
}: {
	readonly source: RequestSource;
	readonly icon: ComponentType | undefined;
	readonly id?: string;
	readonly time?: ReactNode;
}) {
	const { t } = useMessages(messages);
	const plugin = by === "Plugin";
	const Icon = icon ?? (plugin ? PlugConnectIcon : InboxIcon);
	return (
		<div className={styles.source} id={id}>
			{by && !plugin ? (
				<PersonInitial name={by} size="small" />
			) : (
				<span aria-hidden="true" className={styles.typeIcon} data-coding-inbox-icon="">
					<Icon />
				</span>
			)}
			<Text className={styles.sourceText}>
				{by && (
					<>
						{plugin ? (
							<span data-coding-inbox-plugin="">{t("inboxPlugin")}</span>
						) : (
							<strong className={styles.person}>{by}</strong>
						)}
						<span aria-hidden="true"> · </span>
					</>
				)}
				<span
					className={styles.name}
					data-coding-inbox-title=""
					data-coding-inbox-session={session ? "" : undefined}
				>
					{title}
				</span>
				{time && (
					<>
						<span aria-hidden="true"> · </span>
						{time}
					</>
				)}
			</Text>
			{context && (
				<Text className={styles.path} data-coding-inbox-workspace="">
					{context}
				</Text>
			)}
		</div>
	);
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
