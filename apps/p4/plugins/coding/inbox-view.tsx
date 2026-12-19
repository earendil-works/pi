// The Inbox is a page of rows. A request opens over the list on desktop and at its own address on a phone.

import { announce, Tabs } from "@earendil-works/elanor-react";
import type { RequestId } from "@earendil-works/p4/v1";
import {
	InboxIcon,
	RowHeading,
	SheetFrame,
	useMessages,
	useNarrowViewport,
	useRequest,
	useSheet,
} from "@earendil-works/p4/v1/web";
import { TitledPage } from "@earendil-works/p4/v1/web/things";
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import shell from "./coding.module.css";
import styles from "./inbox.module.css";
import { type InboxData, type InboxTab, useInboxPage } from "./inbox-data.ts";
import { InboxDetail } from "./inbox-detail.tsx";
import { InboxList } from "./inbox-list.tsx";
import { InboxEmpty, InboxError } from "./inbox-parts.tsx";
import { messages } from "./messages.ts";

/** Keep both lists and their cursors while a phone shows a request. */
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
	const { t, locale } = useMessages(messages);
	const title = t("inbox");
	const page = useRef<HTMLElement>(null);
	const narrow = useNarrowViewport();
	const sheet = useSheet();
	const [selected, setSelected] = useState<RequestId>();
	const [tab, setTab] = useState<InboxTab>("waiting");
	const activeTab = request === undefined && inbox.hold.kind === "ready" && inbox.connected ? tab : undefined;
	const waiting = useInboxPage(inbox.load, "waiting", activeTab);
	const history = useInboxPage(inbox.load, "history", activeTab);
	const [showHistory, setShowHistory] = useState(false);
	useLayoutEffect(() => {
		// Keep the tabs in place during a refresh and leave failed reads accessible for retry.
		const result = history.current;
		if (!result || result.kind === "loading") return;
		const empty = result.kind === "ready" && result.page.rows.length === 0;
		setShowHistory(!empty);
		if (empty && tab === "history") {
			setTab("waiting");
			page.current?.focus();
		}
	}, [tab, history.current]);
	const detail = sheet.isOpen("detail") ? selected : undefined;
	const state = useRequest(request ?? detail, { onRefresh: () => inbox.refresh(inbox.serverRevision) });
	useEffect(() => {
		// Announce the page without taking focus away from the sidebar.
		if (request === undefined && page.current) announce(title, page.current);
	}, [request, title]);
	const open = (id: RequestId) => {
		if (narrow) return select(id);
		setSelected(id);
		sheet.open("detail", {
			ended: () =>
				requestAnimationFrame(() => {
					if (sheet.isOpen("detail") || !page.current) return;
					// The row may have been redrawn or removed while the sheet was open.
					const row = page.current.querySelector<HTMLButtonElement>(`[data-coding-inbox-row="${CSS.escape(id)}"]`);
					(row ?? page.current).focus({ preventScroll: true });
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
		const label = (
			<span className={styles.waiting}>
				{t("inboxWaiting")}
				{inbox.count !== undefined && inbox.count > 0 && (
					<span className={shell.inboxBadge} data-coding-inbox-count={inbox.count}>
						{inbox.count.toLocaleString(locale)}
					</span>
				)}
			</span>
		);
		const pending = (
			<>
				{inbox.countFailed && <InboxError onRetry={inbox.retryCount}>{t("inboxCountFailed")}</InboxError>}
				<InboxList list={waiting} renderDescription={state.renderDescription} select={open} />
			</>
		);
		content = showHistory ? (
			<Tabs.Root value={tab} onValueChange={(value) => setTab(value === "history" ? "history" : "waiting")}>
				<RowHeading>
					<Tabs.List aria-label={title} className={styles.tabs} render={<span />}>
						<Tabs.Tab value="waiting">{label}</Tabs.Tab>
						<Tabs.Tab value="history">{t("inboxHistory")}</Tabs.Tab>
						<Tabs.Indicator />
					</Tabs.List>
				</RowHeading>
				<Tabs.Panel value="waiting">{pending}</Tabs.Panel>
				<Tabs.Panel value="history">
					<InboxList list={history} renderDescription={state.renderDescription} select={open} />
				</Tabs.Panel>
			</Tabs.Root>
		) : (
			<>
				<RowHeading>{label}</RowHeading>
				{pending}
			</>
		);
	}
	return (
		<section className={shell.screen} data-coding-inbox="" aria-label={title} ref={page} tabIndex={-1}>
			<TitledPage Icon={InboxIcon} title={title} subtitle={t("inboxSubtitle")}>
				{content}
			</TitledPage>
			{detail !== undefined ? (
				<SheetFrame onClose={sheet.close} title={title}>
					<InboxDetail key={detail} request={detail} state={state} onBack={sheet.close} />
				</SheetFrame>
			) : null}
		</section>
	);
}
