// The list and the arrows share a selection, in both the desktop pane and the phone drawer.

import { announce, IconButton, Stack } from "@earendil-works/elanor-react";
import type { RequestId } from "@earendil-works/pi-roam/v1";
import { ExpandLessIcon, ExpandMoreIcon, useMessages, useRequest } from "@earendil-works/pi-roam/v1/web";
import { RequestBrowser } from "@earendil-works/pi-roam/v1/web/things";
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import styles from "./inbox.module.css";
import type { InboxData, useInboxPage } from "./inbox-data.ts";
import { InboxDetail } from "./inbox-detail.tsx";
import { InboxError } from "./inbox-parts.tsx";
import { messages } from "./messages.ts";

type List = ReturnType<typeof useInboxPage>;

export function WaitingSheet({
	request,
	select,
	inbox,
	list,
	onClose,
}: {
	readonly request: RequestId;
	readonly select: (id: RequestId) => void;
	readonly inbox: InboxData;
	readonly list: List;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(messages);
	const { previous, next, retry } = useWaitingNavigation(request, select, list, inbox.declines.items, onClose);
	const state = useRequest(request, { onRefresh: () => inbox.refresh(inbox.serverRevision) });
	const controls = useRef<HTMLDivElement>(null);
	// The last read's, so a reread doesn't announce it again.
	const description = state.shown?.description;
	useEffect(() => {
		if (controls.current && description) announce(description, controls.current);
	}, [description]);
	const navigation = (
		<Stack align="center" direction="row" gap="small" className={styles.navigation} ref={controls}>
			<IconButton
				aria-label={t("inboxPrevious")}
				data-coding-inbox-previous=""
				disabled={!previous}
				density="default"
				focusableWhenDisabled
				hierarchy="tertiary"
				onClick={previous}
			>
				<ExpandLessIcon />
			</IconButton>
			<IconButton
				aria-label={t("inboxNext")}
				data-coding-inbox-next=""
				disabled={!next}
				density="default"
				focusableWhenDisabled
				hierarchy="tertiary"
				onClick={next}
			>
				<ExpandMoreIcon />
			</IconButton>
		</Stack>
	);
	return (
		<RequestBrowser title={t("inboxWaiting")} navigation={navigation} onClose={onClose}>
			{retry && <InboxError onRetry={retry}>{t("inboxLoadFailed")}</InboxError>}
			<InboxDetail key={request} request={request} state={state} />
		</RequestBrowser>
	);
}

function useWaitingNavigation(
	request: RequestId,
	select: (id: RequestId) => void,
	{ current, read }: List,
	declines: InboxData["declines"]["items"],
	onClose: () => void,
) {
	const lastOrder = useRef<readonly RequestId[]>([]);
	const ready = current?.kind === "ready" ? current : undefined;
	const page = ready?.page;
	const order = useMemo(() => {
		const dismissed = new Set(declines.filter((item) => item.phase !== "failed").map((item) => item.request));
		return page?.rows.map((row) => row.request).filter((id) => !dismissed.has(id));
	}, [page, declines]);
	const index = order?.indexOf(request) ?? -1;
	useLayoutEffect(() => {
		// A refresh temporarily drops the pages. Keep the current form mounted until its new position is known.
		if (!order) return;
		if (index >= 0) {
			lastOrder.current = order;
			return;
		}
		const before = lastOrder.current;
		const from = before.indexOf(request);
		const open = new Set(order);
		const after = before.slice(from + 1).find((id) => open.has(id));
		// A selected request from a later page may still be open. Wait for its page before replacing it.
		if (after === undefined && page?.next !== undefined) return;
		const earlier = before.slice(0, from).findLast((id) => open.has(id));
		const replacement = after ?? earlier ?? order[0];
		if (replacement === undefined) onClose();
		else select(replacement);
	}, [request, index, order, page, select, onClose]);

	// Fetch the next page at the boundary, also when a revision has reset the list to its first page.
	const needsPage = page?.next !== undefined && (index === -1 || index + 1 === order?.length);
	useEffect(() => {
		if (needsPage && ready?.more === "idle") read(page);
	}, [needsPage, ready, read, page]);
	const previous = index > 0 ? order?.[index - 1] : undefined;
	const next = index >= 0 ? order?.[index + 1] : undefined;
	return {
		previous: previous === undefined ? undefined : () => select(previous),
		next: next === undefined ? undefined : () => select(next),
		retry: current?.kind === "failed" || (needsPage && ready?.more === "failed") ? () => read(page) : undefined,
	};
}
