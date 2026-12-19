// Coding supplies the Inbox requester and navigation. The request's plugin supplies the form.

import { Button, Link, Stack, Text } from "@earendil-works/elanor-react";
import type { RequestId, RequestView } from "@earendil-works/p4/v1";
import { ChevronLeftIcon, InfoIcon, RequestSheet, useMessages, type useRequest } from "@earendil-works/p4/v1/web";
import { type ReactNode, useEffect, useRef } from "react";
import styles from "./inbox.module.css";
import {
	InboxEmpty,
	InboxError,
	InboxSource,
	RequestAge,
	useConversationHref,
	useInboxSource,
} from "./inbox-parts.tsx";
import { messages } from "./messages.ts";

export function InboxDetail({
	request,
	state,
	onBack,
}: {
	readonly request: RequestId;
	readonly state: ReturnType<typeof useRequest>;
	/** Direct links have no sheet to close. */
	readonly onBack?: () => void;
}) {
	const { view, unavailable, failed, retry } = state;
	const { t } = useMessages(messages);
	const back = useRef<HTMLButtonElement>(null);
	useEffect(() => back.current?.focus(), []);
	const detail = (content: ReactNode) => (
		<Stack align="stretch" gap="medium" className={styles.detail} data-coding-inbox-detail={request}>
			{onBack && (
				<Button
					className={styles.back}
					hierarchy="tertiary"
					iconStart={<ChevronLeftIcon />}
					onClick={onBack}
					ref={back}
				>
					{t("inboxBack")}
				</Button>
			)}
			{content}
		</Stack>
	);
	if (unavailable)
		return detail(<InboxEmpty icon={<InfoIcon aria-hidden="true" />}>{t("requestUnavailable")}</InboxEmpty>);
	if (failed) return detail(<InboxError onRetry={retry}>{t("requestLoadFailed")}</InboxError>);
	return detail(
		<RequestSheet
			state={state}
			requester={view && <Requester view={view} icon={state.icon} />}
			navigation={view?.available && view.conversation && <OpenConversation origin={view.conversation} />}
		/>,
	);
}

function Requester({
	view,
	icon,
}: {
	readonly view: RequestView;
	readonly icon: ReturnType<typeof useRequest>["icon"];
}) {
	const { t } = useMessages(messages);
	const source = useInboxSource();
	return (
		<InboxSource
			source={source(view)}
			icon={icon}
			time={
				view.outcome === null ? (
					<RequestAge at={view.raisedAt} />
				) : (
					<time dateTime={new Date(view.outcome.at).toISOString()}>{t("inboxClosedAt", view.outcome.at)}</time>
				)
			}
		/>
	);
}

function OpenConversation({ origin }: { readonly origin: NonNullable<RequestView["conversation"]> }) {
	const href = useConversationHref(origin);
	const { t } = useMessages(messages);
	if (!href) return null;
	return (
		<Text className={styles.requestContext}>
			<Link href={href} variant="inherit">
				{t("requestOpenConversation")}
			</Link>
		</Text>
	);
}
