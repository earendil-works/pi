// Icons, requester and place labels, feedback and timestamps shared by the Inbox views and rail.

import { EmptyState, Notice } from "@earendil-works/elanor-react";
import type { EpochMs, RequestView } from "@earendil-works/p4/v1";
import { messages as transcriptMessages } from "@earendil-works/p4/v1/transcript";
import { SmartToyIcon, useMessages } from "@earendil-works/p4/v1/web";
import { PersonInitial } from "@earendil-works/p4/v1/web/chrome";
import { TimeAgo } from "@earendil-works/p4/v1/web/sessions";
import type { ReactNode } from "react";
import styles from "./inbox.module.css";
import { messages } from "./messages.ts";

/** The incoming tray used by the Inbox button and its empty states. */
export function InboxIcon() {
	return (
		<svg aria-hidden="true" focusable="false" height="20" viewBox="0 0 24 24" width="20">
			<path
				d="M6 4h12l4 9v5a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-5l4-9Zm-4 9h6l2 3h4l2-3h6"
				fill="none"
				stroke="currentColor"
				strokeLinecap="round"
				strokeLinejoin="round"
				strokeWidth="2"
			/>
		</svg>
	);
}

/** Omit the stored root name from projected paths to workspaces beneath it. */
export function inboxPlaceLabel(place: string): string {
	return place.replace(/^Root › /, "");
}

export function InboxAsker({
	request,
	summary,
	children,
}: {
	readonly request: Pick<RequestView, "asker" | "conversation">;
	readonly summary?: ReactNode;
	readonly children?: ReactNode;
}) {
	const { t } = useMessages(transcriptMessages);
	const { asker, conversation } = request;
	// The current projection has no source-kind field. A conversation belongs to an agent, and the server's
	// own agent labels cover requests with no conversation or no transcript access.
	const agent = conversation !== undefined || asker === "Agent" || asker.endsWith("'s agent");
	return (
		<>
			{agent ? (
				<span aria-hidden="true" className={styles.agentIcon} data-coding-inbox-agent="">
					<SmartToyIcon />
				</span>
			) : (
				<PersonInitial name={asker} />
			)}
			<span className={styles.askerCopy}>
				<span>
					<strong>{agent ? t("anAgent") : asker}</strong>
					{summary === undefined ? null : <> · {summary}</>}
				</span>
				{children}
			</span>
		</>
	);
}

export function InboxError({ children, onRetry }: { readonly children: ReactNode; readonly onRetry?: () => void }) {
	const { t } = useMessages(messages);
	return (
		<Notice.Root className={styles.feedback} live={false} semantic="negative">
			<Notice.Icon />
			<Notice.Title role="alert">{children}</Notice.Title>
			{onRetry === undefined ? null : (
				<Notice.Actions>
					<Notice.Action onClick={onRetry}>{t("inboxRetry")}</Notice.Action>
				</Notice.Actions>
			)}
		</Notice.Root>
	);
}

export function InboxEmpty({
	icon,
	children,
	level = 2,
}: {
	readonly icon: ReactNode;
	readonly children: ReactNode;
	readonly level?: 2 | 3;
}) {
	return (
		<EmptyState.Root className={styles.feedback}>
			<EmptyState.Illustration>{icon}</EmptyState.Illustration>
			<EmptyState.Body>
				<EmptyState.Copy className={styles.emptyCopy}>
					<EmptyState.Title className={styles.emptyTitle} level={level}>
						{children}
					</EmptyState.Title>
				</EmptyState.Copy>
			</EmptyState.Body>
		</EmptyState.Root>
	);
}

export function RequestAge({ at, className }: { readonly at: EpochMs; readonly className?: string }) {
	return (
		<time className={className} dateTime={new Date(at).toISOString()}>
			<TimeAgo at={at} />
		</time>
	);
}
