// Both tabs keep the Inbox's newest-first order across pages.

import { Button, Chip, Stack, Text } from "@earendil-works/elanor-react";
import type { RequestId, RequestView } from "@earendil-works/pi-roam/v1";
import { ActionRow, RowList, useMessages, useNarrowViewport, type useRequest } from "@earendil-works/pi-roam/v1/web";
import { useId, useLayoutEffect, useRef } from "react";
import styles from "./inbox.module.css";
import { InboxActions } from "./inbox-actions.tsx";
import type { InboxData, useInboxPage } from "./inbox-data.ts";
import { InboxError, InboxSource, NoRequests, RequestAge, type RequestSource, useInboxSource } from "./inbox-parts.tsx";
import { messages } from "./messages.ts";

type RequestRows = {
	readonly selected?: RequestId;
	readonly declines?: InboxData["declines"];
	readonly state: Pick<ReturnType<typeof useRequest>, "iconFor" | "renderDescription">;
	readonly select: (request: RequestId) => void;
};

/** A tab's loaded requests, with a single action for the next page or its retry. */
export function InboxList({
	list: { current, read },
	showEmpty = true,
	selected,
	declines,
	state,
	select,
}: RequestRows & { readonly list: ReturnType<typeof useInboxPage>; readonly showEmpty?: boolean }) {
	const { t } = useMessages(messages);
	const source = useInboxSource();
	if (!current || current.kind === "loading") return <output>{t("loading")}</output>;
	if (current.kind === "failed") return <InboxError onRetry={() => read()}>{t("inboxLoadFailed")}</InboxError>;
	const { page, more } = current;
	if (page.rows.length === 0) return showEmpty ? <NoRequests /> : null;
	return (
		<div className={styles.list} data-coding-inbox-list="">
			<RowList>
				{page.rows.map((row) => (
					<RequestRow
						key={row.request}
						selected={selected}
						declines={declines}
						row={row}
						source={source(row)}
						state={state}
						select={select}
					/>
				))}
			</RowList>
			{more === "failed" && <InboxError>{t("inboxLoadFailed")}</InboxError>}
			{page.next !== undefined && more !== "preview" && (
				<RowList>
					<ActionRow
						disabled={more === "loading"}
						label={t(more === "loading" ? "loading" : more === "failed" ? "inboxRetry" : "inboxMore")}
						onChoose={() => read(page)}
						plain
					/>
				</RowList>
			)}
		</div>
	);
}

function RequestRow({
	row,
	selected,
	source,
	declines,
	state,
	select,
}: RequestRows & { readonly row: RequestView; readonly source: RequestSource }) {
	const { t } = useMessages(messages);
	const sender = useId();
	const narrow = useNarrowViewport();
	const responses = row.answered + (row.declined ?? 0);
	const progress =
		row.outcome === null && row.rule.kind !== "first" && row.eligible > 1
			? t("inboxResponses", responses, row.eligible)
			: undefined;
	const item = declines?.items.find((item) => item.request === row.request);
	const pending = item !== undefined && item.phase !== "failed";
	const canDecline =
		declines && row.available && row.canAnswer && !row.outcome && !row.youAnswered && !row.youDeclined;
	const undo = useRef<HTMLButtonElement>(null);
	const open = useRef<HTMLButtonElement>(null);
	const current = !narrow && selected === row.request;
	const container = useRef<HTMLLIElement>(null);
	useLayoutEffect(() => {
		if (current) container.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
	}, [current]);
	const wasPending = useRef(pending);
	useLayoutEffect(() => {
		if (wasPending.current !== pending) {
			(pending ? undo : open).current?.focus({ preventScroll: true });
			wasPending.current = pending;
		}
	}, [pending]);
	return (
		<li className={styles.item} data-coding-inbox-item={row.request} ref={container}>
			{pending && declines ? (
				<Stack direction="row" gap="auto" align="center">
					<Text role="status" className={styles.secondary}>
						{t("inboxDeclining")}
					</Text>
					{item.phase === "undo" && (
						<Button
							ref={undo}
							className={styles.undo}
							hierarchy="tertiary"
							onClick={() => declines.update(row.request, item)}
						>
							{t("inboxUndo")}
						</Button>
					)}
				</Stack>
			) : (
				<Stack gap="small" align="stretch">
					<div className={styles.rowHeader}>
						<InboxSource source={source} icon={state.iconFor(row)} id={sender} />
						<div className={styles.actions}>
							<RequestAge at={row.outcome?.at ?? row.raisedAt} />
							<InboxActions
								row={row}
								line={source.title}
								onDecline={canDecline ? () => declines.update(row.request, item, "undo") : undefined}
							/>
						</div>
					</div>
					<Button
						ref={open}
						className={styles.open}
						hierarchy="tertiary"
						data-coding-inbox-row={row.request}
						aria-describedby={sender}
						aria-current={current ? "true" : undefined}
						aria-haspopup={narrow ? "dialog" : undefined}
						onClick={() => select(row.request)}
					>
						<Text render={<span />} className={styles.summary}>
							{state.renderDescription(row)}
						</Text>
						{!row.outcome && row.why && (
							<Text render={<span />} className={styles.secondary} data-coding-inbox-reason="">
								{row.why}
							</Text>
						)}
						{progress && (
							<Text render={<span />} className={styles.secondary}>
								{progress}
							</Text>
						)}
						{row.outcome && (
							<Chip.Root
								density="compact"
								variant="soft"
								semantic={row.outcome.kind === "resolved" ? "positive" : "neutral"}
							>
								<Chip.Label>
									<Decision row={row} />
								</Chip.Label>
							</Chip.Root>
						)}
					</Button>
					{item?.phase === "failed" && <InboxError>{t("inboxDeclineFailed")}</InboxError>}
				</Stack>
			)}
		</li>
	);
}

// A resolved request need not be an approval. Use only the outcome's visible attribution, never an answer payload.
function Decision({ row }: { readonly row: RequestView }) {
	const { t } = useMessages(messages);
	const outcome = row.outcome;
	switch (outcome?.kind) {
		case "resolved": {
			if (row.youAnswered && !row.youDeclined) return t("inboxAnswered");
			const name = outcome.answers?.length === 1 && outcome.answers[0]?.name;
			return name ? t("inboxAnsweredBy", name) : t("inboxResolved");
		}
		case "declined":
			if (row.youDeclined) return t("inboxYouDeclined");
			return outcome.name ? t("inboxDeclinedBy", outcome.name) : t("inboxDeclined");
		case "expired":
			return t("inboxExpired");
		case "closed":
			return t(outcome.why === "withdrawn" ? "inboxWithdrawn" : "inboxClosed");
	}
}
