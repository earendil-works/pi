// The list is a Coding page. Desktop opens a request above it, while the phone routes to the request.

import { Heading } from "@earendil-works/elanor-react";
import type { RequestId } from "@earendil-works/p4/v1";
import { InboxIcon, SheetFrame, useMessages, useNarrowViewport, useRequest, useSheet } from "@earendil-works/p4/v1/web";
import { type ReactNode, useEffect, useRef, useState } from "react";
import styles from "./inbox.module.css";
import type { useInbox } from "./inbox-data.ts";
import { InboxDetail } from "./inbox-detail.tsx";
import { InboxList } from "./inbox-list.tsx";
import { InboxEmpty, InboxError } from "./inbox-parts.tsx";
import { messages } from "./messages.ts";

export type InboxData = ReturnType<typeof useInbox>;

export function InboxView({
	inbox,
	request,
	select,
	back,
}: {
	readonly inbox: InboxData;
	readonly request: RequestId | undefined;
	readonly select: (request: RequestId) => void;
	readonly back: () => void;
}) {
	const { t } = useMessages(messages);
	const title = useRef<HTMLHeadingElement>(null);
	const narrow = useNarrowViewport();
	const sheet = useSheet();
	const [selected, setSelected] = useState<RequestId>();
	const detail = sheet.isOpen("detail") ? selected : undefined;
	const state = useRequest(request ?? detail, { onRefresh: () => inbox.refresh(inbox.serverRevision) });
	useEffect(() => {
		if (request === undefined) title.current?.focus();
	}, [request]);
	const open = (id: RequestId, button: HTMLButtonElement) => {
		if (narrow) return select(id);
		setSelected(id);
		sheet.open("detail", {
			ended: () =>
				requestAnimationFrame(() => {
					// A reply or refresh can remove the row while the sheet is open.
					if (button.isConnected) button.focus({ preventScroll: true });
					else title.current?.focus();
				}),
		});
	};
	let content: ReactNode;
	if (request !== undefined) {
		content = <InboxDetail key={request} request={request} state={state} onBack={back} />;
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
				load={inbox.load}
				renderDescription={state.renderDescription}
				retryCount={inbox.retryCount}
				select={open}
			/>
		);
	}
	return (
		<section className={styles.route}>
			<div className={styles.body} data-coding-inbox="">
				<Heading className={styles.routeTitle} level={1} ref={title} size={4} tabIndex={-1}>
					{t("inbox")}
				</Heading>
				{content}
			</div>
			{detail !== undefined ? (
				<SheetFrame onClose={sheet.close} title={t("inbox")}>
					<div className={styles.body}>
						<InboxDetail key={detail} request={detail} state={state} onBack={sheet.close} />
					</div>
				</SheetFrame>
			) : null}
		</section>
	);
}
