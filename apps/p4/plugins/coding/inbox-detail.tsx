// Coding supplies the Inbox requester and navigation. The request's plugin supplies the form.

import { Button, Link, Stack, Text } from "@earendil-works/elanor-react";
import { checkValue, type RequestId, type RequestView } from "@earendil-works/p4/v1";
import { ConversationKey } from "@earendil-works/p4/v1/harness";
import {
	ChevronLeftIcon,
	InfoIcon,
	RequestSheet,
	useLinks,
	useMessages,
	type useRequest,
} from "@earendil-works/p4/v1/web";
import type { EntryId } from "@earendil-works/pi-durable";
import { type ReactNode, useEffect, useRef } from "react";
import { codingRoute } from "./app-route.ts";
import styles from "./inbox.module.css";
import { InboxEmpty, InboxError, RequestAge, useInboxAsker, useInboxPlace } from "./inbox-parts.tsx";
import { messages } from "./messages.ts";
import { CodingApp } from "./plugin.ts";

export function InboxDetail({
	request,
	state,
	onBack,
}: {
	readonly request: RequestId;
	readonly state: ReturnType<typeof useRequest>;
	readonly onBack: () => void;
}) {
	const { view, unavailable, failed, retry } = state;
	const { t } = useMessages(messages);
	const back = useRef<HTMLButtonElement>(null);
	useEffect(() => back.current?.focus(), []);
	const detail = (content: ReactNode) => (
		<Stack align="stretch" gap="medium" className={styles.detail} data-coding-inbox-detail={request}>
			<Button
				className={styles.back}
				hierarchy="tertiary"
				iconStart={<ChevronLeftIcon />}
				onClick={onBack}
				ref={back}
			>
				{t("inboxBack")}
			</Button>
			{content}
		</Stack>
	);
	if (unavailable)
		return detail(<InboxEmpty icon={<InfoIcon aria-hidden="true" />}>{t("requestUnavailable")}</InboxEmpty>);
	if (failed) return detail(<InboxError onRetry={retry}>{t("requestLoadFailed")}</InboxError>);
	return detail(
		<RequestSheet
			state={state}
			requester={view && <Requester view={view} />}
			navigation={view?.available && view.conversation && <OpenConversation origin={view.conversation} />}
		/>,
	);
}

function Requester({ view }: { readonly view: RequestView }) {
	const { t } = useMessages(messages);
	const place = useInboxPlace();
	const { Icon, name } = useInboxAsker(view);
	return (
		<Stack align="center" direction="row" gap="small">
			<Icon />
			<Stack gap="xxSmall">
				<strong>{name}</strong>
				<Text className={styles.requestContext}>
					{place(view)} <span aria-hidden="true">{"·\u00a0"}</span>
					{view.outcome === null ? (
						<RequestAge at={view.raisedAt} />
					) : (
						<time dateTime={new Date(view.outcome.at).toISOString()}>{t("inboxClosedAt", view.outcome.at)}</time>
					)}
				</Text>
			</Stack>
		</Stack>
	);
}

function OpenConversation({ origin }: { readonly origin: NonNullable<RequestView["conversation"]> }) {
	const links = useLinks();
	const { t } = useMessages(messages);
	const { key, entry, session } = origin;
	const conversation = Number(key);
	const id = Number(entry);
	// Both values arrive as decimal strings. Reject any conversion that could address a different entry.
	if (
		checkValue(ConversationKey, key) !== undefined ||
		!Number.isSafeInteger(conversation) ||
		conversation < 1 ||
		String(conversation) !== key ||
		!Number.isSafeInteger(id) ||
		id < 1 ||
		String(id) !== entry
	)
		return null;
	const piece = codingRoute.format({ kind: "message", conversation: key as ConversationKey, entry: id as EntryId });
	const href = links.href({ kind: "workspace", workspace: session }, { kind: "app", app: CodingApp, piece });
	return (
		<Text className={styles.requestContext}>
			<Link href={href} variant="inherit">
				{t("requestOpenConversation")}
			</Link>
		</Text>
	);
}
