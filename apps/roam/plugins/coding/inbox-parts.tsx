// Requester and place labels, feedback and timestamps shared by the Inbox views.

import { EmptyState, Heading, IconButton, SearchDialog, Stack, Strong, Text } from "@earendil-works/elanor-react";
import type { EntryId } from "@earendil-works/pi-durable";
import { checkValue, type EpochMs, type RequestView } from "@earendil-works/pi-roam/v1";
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import {
	ActionRow,
	ErrorLine,
	ExpandLessIcon,
	ExpandMoreIcon,
	InboxIcon,
	PlugConnectIcon,
	RowList,
	TaskAltIcon,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { PersonInitial } from "@earendil-works/pi-roam/v1/web/chrome";
import { usePlaceAt } from "@earendil-works/pi-roam/v1/web/kit";
import { TimeAgo } from "@earendil-works/pi-roam/v1/web/sessions";
import { type ComponentType, type ReactNode, useCallback, useState } from "react";
import styles from "./inbox.module.css";
import { messages } from "./messages.ts";

/** Both the list and detail can link only to a visible, committed request card. */
export function requestEntry(view: RequestView) {
	if (!view.available || !view.conversation) return undefined;
	const { key, entry, session } = view.conversation;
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
	return { session, conversation: key as ConversationKey, entry: id as EntryId };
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
	metadata,
}: {
	readonly source: RequestSource;
	readonly icon: ComponentType | undefined;
	readonly id?: string;
	/** In detail, show the timestamp and session link below the expandable title. */
	readonly metadata?: ReactNode;
}) {
	const { t } = useMessages(messages);
	const detail = metadata !== undefined;
	const plugin = by === "Plugin";
	const Icon = icon ?? (plugin ? PlugConnectIcon : InboxIcon);
	const name = (
		<>
			{by && (
				<>
					{plugin ? (
						<span data-coding-inbox-plugin="">{t("inboxPlugin")}</span>
					) : (
						<Strong className={styles.person}>{by}</Strong>
					)}
					<span aria-hidden="true"> · </span>
				</>
			)}
			<span className={styles.name} data-coding-inbox-title="" data-coding-inbox-session={session ? "" : undefined}>
				{title}
			</span>
		</>
	);
	return (
		<div className={styles.source} id={id}>
			{by && !plugin ? (
				<PersonInitial name={by} size="small" />
			) : (
				<span aria-hidden="true" className={styles.typeIcon} data-coding-inbox-icon="">
					<Icon />
				</span>
			)}
			{detail ? <TwoLineTitle key={title}>{name}</TwoLineTitle> : <Text className={styles.sourceText}>{name}</Text>}
			{detail ? (
				<Text className={styles.path} data-coding-inbox-subtitle="">
					{context && (
						<>
							<span data-coding-inbox-workspace="">{context}</span>
							<span aria-hidden="true"> · </span>
						</>
					)}
					{metadata}
				</Text>
			) : (
				context && (
					<Text className={styles.path} data-coding-inbox-workspace="">
						{context}
					</Text>
				)
			)}
		</div>
	);
}

/** Only offer a disclosure when the name actually overflows the current pane or drawer. */
function TwoLineTitle({ children }: { readonly children: ReactNode }) {
	const { t } = useMessages(messages);
	const [clipped, setClipped] = useState(false);
	const [expanded, setExpanded] = useState(false);
	const measure = useCallback((node: HTMLSpanElement | null) => {
		if (!node) return;
		const observer = new ResizeObserver(() => setClipped(node.scrollHeight > node.clientHeight));
		observer.observe(node);
		return () => observer.disconnect();
	}, []);
	return (
		<Stack direction="row" align="center" gap="xSmall">
			<Text
				className={styles.sourceText}
				data-coding-inbox-byline=""
				render={expanded ? undefined : <SearchDialog.ResultExcerpt ref={measure} />}
			>
				{children}
			</Text>
			{clipped && (
				<IconButton
					hierarchy="tertiary"
					aria-label={t(expanded ? "inboxCollapseTitle" : "inboxExpandTitle")}
					aria-expanded={expanded}
					data-coding-inbox-expand=""
					onClick={() => setExpanded(!expanded)}
				>
					{expanded ? <ExpandLessIcon /> : <ExpandMoreIcon />}
				</IconButton>
			)}
		</Stack>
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

/** The empty state for the Inbox list. */
export function NoRequests() {
	const { t } = useMessages(messages);
	return (
		<EmptyState.Root data-coding-inbox-empty="" role="status">
			<EmptyState.Body>
				<Stack align="center">
					<Stack align="center" direction="row" gap="small">
						<TaskAltIcon aria-hidden />
						<Heading level={3} size={6}>
							{t("inboxEmpty")}
						</Heading>
					</Stack>
				</Stack>
			</EmptyState.Body>
		</EmptyState.Root>
	);
}

/** An unavailable Inbox or request. */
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
