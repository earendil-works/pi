// A selection shares one history entry across the side pane and phone drawer. Direct links still have their own page.

import { announce, Tabs } from "@earendil-works/elanor-react";
import type { RequestId } from "@earendil-works/pi-roam/v1";
import { InboxIcon, RowHeading, useMessages, useRequest, useSheet } from "@earendil-works/pi-roam/v1/web";
import { RequestBrowser, TitledPage } from "@earendil-works/pi-roam/v1/web/things";
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import shell from "./coding.module.css";
import styles from "./inbox.module.css";
import { type InboxData, type InboxTab, useInboxPage } from "./inbox-data.ts";
import { InboxDetail } from "./inbox-detail.tsx";
import { InboxList } from "./inbox-list.tsx";
import { InboxEmpty, InboxError } from "./inbox-parts.tsx";
import { WaitingSheet } from "./inbox-waiting-sheet.tsx";
import { messages } from "./messages.ts";
import { SplitScreen } from "./split-screen.tsx";

/** Keep both lists and their cursors while a request is open. */
export function InboxView({
	inbox,
	request,
	back,
}: {
	readonly inbox: InboxData;
	readonly request: RequestId | undefined;
	readonly back: () => void;
}) {
	const { t, locale } = useMessages(messages);
	const title = t("inbox");
	const page = useRef<HTMLElement>(null);
	const sheet = useSheet();
	const [selected, setSelected] = useState<RequestId>();
	const opener = useRef<RequestId>(undefined);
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
			opener.current = undefined;
			sheet.close();
			setTab("waiting");
			page.current?.focus();
		}
	}, [tab, history.current, sheet.close]);
	const browsing = sheet.isOpen("detail");
	const historyRequest = browsing && tab === "history" ? selected : undefined;
	const state = useRequest(request ?? historyRequest, { onRefresh: () => inbox.refresh(inbox.serverRevision) });
	useEffect(() => {
		// Announce the page without taking focus away from the sidebar.
		if (request === undefined && page.current) announce(title, page.current);
	}, [request, title]);
	const open = (id: RequestId) => {
		opener.current = id;
		setSelected(id);
		if (browsing) return;
		sheet.open("detail", {
			ended: () =>
				requestAnimationFrame(() => {
					const from = opener.current;
					if (sheet.isOpen("detail") || !page.current || !from) return;
					// The row may have been redrawn or removed while the sheet was open.
					const row = page.current.querySelector<HTMLButtonElement>(
						`[data-coding-inbox-row="${CSS.escape(from)}"]`,
					);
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
		const count = inbox.count ?? 0;
		const showHeading = count > 0 || (waiting.current?.kind === "ready" && waiting.current.page.rows.length > 0);
		const label = (
			<span className={styles.waiting}>
				{t("inboxWaiting")}
				{count > 0 && (
					<span className={shell.inboxBadge} data-coding-inbox-count={count}>
						{count.toLocaleString(locale)}
					</span>
				)}
			</span>
		);
		const pending = (
			<>
				{inbox.countFailed && <InboxError onRetry={inbox.retryCount}>{t("inboxCountFailed")}</InboxError>}
				<InboxList
					list={waiting}
					showEmpty={!browsing && count === 0}
					selected={browsing ? selected : undefined}
					declines={inbox.declines}
					state={state}
					select={open}
				/>
			</>
		);
		content = showHistory ? (
			<Tabs.Root
				value={tab}
				onValueChange={(value) => {
					opener.current = undefined;
					sheet.close();
					setTab(value === "history" ? "history" : "waiting");
				}}
			>
				<RowHeading>
					<Tabs.List aria-label={title} className={styles.tabs} render={<span />}>
						<Tabs.Tab value="waiting">{label}</Tabs.Tab>
						<Tabs.Tab value="history">{t("inboxHistory")}</Tabs.Tab>
						<Tabs.Indicator />
					</Tabs.List>
				</RowHeading>
				<Tabs.Panel value="waiting">{pending}</Tabs.Panel>
				<Tabs.Panel value="history">
					<InboxList list={history} selected={historyRequest} state={state} select={open} />
				</Tabs.Panel>
			</Tabs.Root>
		) : (
			<>
				{showHeading && <RowHeading>{label}</RowHeading>}
				{pending}
			</>
		);
	}
	const detail =
		!browsing || selected === undefined ? null : tab === "waiting" ? (
			<WaitingSheet request={selected} select={setSelected} inbox={inbox} list={waiting} onClose={sheet.close} />
		) : (
			<RequestBrowser onClose={sheet.close} title={t("inboxHistory")}>
				<InboxDetail key={selected} request={selected} state={state} />
			</RequestBrowser>
		);
	return (
		<SplitScreen detail={detail}>
			<section
				className={`${shell.hosted} ${styles.page}`}
				data-coding-inbox=""
				aria-label={title}
				ref={page}
				tabIndex={-1}
			>
				<TitledPage Icon={InboxIcon} title={title} subtitle={t("inboxSubtitle")}>
					{content}
				</TitledPage>
			</section>
		</SplitScreen>
	);
}
