// The list is a Coding page. Desktop opens a request above it, while the phone routes to the request.

import { Chip, Heading, Tabs } from "@earendil-works/elanor-react";
import type { RequestId } from "@earendil-works/p4/v1";
import { InboxIcon, SheetFrame, useMessages, useNarrowViewport, useRequest, useSheet } from "@earendil-works/p4/v1/web";
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import shell from "./coding.module.css";
import styles from "./inbox.module.css";
import { type InboxData, type InboxTab, useInboxPage } from "./inbox-data.ts";
import { InboxDetail } from "./inbox-detail.tsx";
import { InboxList } from "./inbox-list.tsx";
import { InboxEmpty, InboxError } from "./inbox-parts.tsx";
import { messages } from "./messages.ts";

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
	const [tab, setTab] = useState<InboxTab>("waiting");
	const activeTab = request === undefined && inbox.hold.kind === "ready" && inbox.connected ? tab : undefined;
	const waiting = useInboxPage(inbox.load, "waiting", activeTab);
	const history = useInboxPage(inbox.load, "history", activeTab);
	const [showHistory, setShowHistory] = useState(false);
	const waitingTab = useRef<HTMLButtonElement>(null);
	useLayoutEffect(() => {
		// Keep the tab in place during a refresh and leave failed reads accessible for retry.
		const result = history.current;
		if (!result || result.kind === "loading") return;
		const empty = result.kind === "ready" && result.page.rows.length === 0;
		setShowHistory(!empty);
		if (empty && tab === "history") {
			setTab("waiting");
			waitingTab.current?.focus();
		}
	}, [tab, history.current]);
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
					if (sheet.isOpen("detail")) return;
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
			<Tabs.Root value={tab} onValueChange={(value) => setTab(value === "history" ? "history" : "waiting")}>
				<Tabs.List aria-label={t("inbox")} className={styles.tabs}>
					<Tabs.Tab ref={waitingTab} value="waiting">
						<span className={styles.waiting}>
							{t("inboxWaiting")}
							{inbox.count !== undefined && <WaitingCount count={inbox.count} />}
						</span>
					</Tabs.Tab>
					{showHistory && <Tabs.Tab value="history">{t("inboxHistory")}</Tabs.Tab>}
					<Tabs.Indicator />
				</Tabs.List>
				{(showHistory ? [waiting, history] : [waiting]).map((list) => (
					<Tabs.Panel key={list.tab} value={list.tab}>
						{list.tab === "waiting" && inbox.countFailed ? (
							<InboxError onRetry={inbox.retryCount}>{t("inboxCountFailed")}</InboxError>
						) : null}
						<InboxList list={list} renderDescription={state.renderDescription} select={open} />
					</Tabs.Panel>
				))}
			</Tabs.Root>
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

function WaitingCount({ count }: { readonly count: number }) {
	const { locale } = useMessages(messages);
	const number = count.toLocaleString(locale);
	return count === 0 ? (
		<Chip.Root data-coding-inbox-count="" density="compact" variant="soft">
			<Chip.Label>{number}</Chip.Label>
		</Chip.Root>
	) : (
		<span className={shell.inboxBadge} data-coding-inbox-count="">
			{number}
		</span>
	);
}
