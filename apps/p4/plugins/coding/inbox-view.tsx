// One Inbox body for Coding's sheet and route. The enclosing visit owns the selected id.

import { Heading } from "@earendil-works/elanor-react";
import type { RequestId } from "@earendil-works/p4/v1";
import { SheetFrame, useMessages } from "@earendil-works/p4/v1/web";
import { type ReactNode, useEffect, useRef } from "react";
import styles from "./inbox.module.css";
import type { useInbox } from "./inbox-data.ts";
import { InboxDetail, useAnswerVisit } from "./inbox-detail.tsx";
import { InboxList } from "./inbox-list.tsx";
import { InboxEmpty, InboxError, InboxIcon } from "./inbox-parts.tsx";
import { messages } from "./messages.ts";

export type InboxData = ReturnType<typeof useInbox>;

export function InboxView({
	inbox,
	request,
	closeSheet,
	select,
	back,
}: {
	readonly inbox: InboxData;
	readonly request: RequestId | undefined;
	readonly closeSheet?: () => void;
	readonly select: (request: RequestId) => void;
	readonly back: () => void;
}) {
	const { t } = useMessages(messages);
	const title = useRef<HTMLHeadingElement>(null);
	const route = closeSheet === undefined;
	const answer = useAnswerVisit(request);
	useEffect(() => {
		if (route && request === undefined) title.current?.focus();
	}, [route, request]);
	let content: ReactNode;
	if (request !== undefined) {
		content = (
			<InboxDetail
				answer={answer}
				connected={inbox.connected}
				key={request}
				onBack={back}
				onRefresh={inbox.refresh}
				request={request}
				revision={inbox.serverRevision}
			/>
		);
	} else if (inbox.hold.kind === "unavailable") {
		content = <InboxEmpty icon={<InboxIcon />}>{t("inboxUnavailable")}</InboxEmpty>;
	} else if (inbox.hold.kind === "loading" || !inbox.connected) {
		content = <output>{t("loading")}</output>;
	} else if (inbox.hold.kind === "failed") {
		content = <InboxError onRetry={inbox.retake}>{t("inboxLoadFailed")}</InboxError>;
	} else {
		content = (
			<InboxList
				count={inbox.count}
				countFailed={inbox.countFailed}
				focusHeading={!route}
				load={inbox.load}
				retryCount={inbox.retryCount}
				select={select}
			/>
		);
	}
	const body = (
		<div className={styles.body} data-coding-inbox="">
			{route ? (
				<Heading className={styles.routeTitle} level={1} ref={title} size={4} tabIndex={-1}>
					{t("inbox")}
				</Heading>
			) : null}
			{content}
		</div>
	);
	return closeSheet === undefined ? (
		<section className={styles.route}>{body}</section>
	) : (
		<SheetFrame onClose={closeSheet} title={t("inbox")}>
			{body}
		</SheetFrame>
	);
}
