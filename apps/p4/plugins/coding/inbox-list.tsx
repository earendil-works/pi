// Both tabs keep the Inbox's newest-first order across pages.

import { Button, Chip, Stack, Text } from "@earendil-works/elanor-react";
import type { RequestId, RequestView } from "@earendil-works/p4/v1";
import { ActionRow, RowList, useMessages, useNarrowViewport } from "@earendil-works/p4/v1/web";
import { type ReactNode, useId, useLayoutEffect, useRef } from "react";
import styles from "./inbox.module.css";
import { InboxActions } from "./inbox-actions.tsx";
import type { InboxData, useInboxPage } from "./inbox-data.ts";
import { InboxError, NoRequests, RequestAge, useInboxAsker, useInboxPlace } from "./inbox-parts.tsx";
import { messages } from "./messages.ts";

type RequestRows = {
	readonly selected?: RequestId;
	readonly declines?: InboxData["declines"];
	readonly renderDescription: (row: RequestView) => ReactNode;
	readonly select: (request: RequestId) => void;
};

/** A tab's loaded requests, with a single action for the next page or its retry. */
export function InboxList({
	list: { current, read },
	showEmpty = true,
	selected,
	declines,
	renderDescription,
	select,
}: RequestRows & { readonly list: ReturnType<typeof useInboxPage>; readonly showEmpty?: boolean }) {
	const { t } = useMessages(messages);
	const place = useInboxPlace();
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
						place={place(row)}
						renderDescription={renderDescription}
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
	place,
	declines,
	renderDescription,
	select,
}: RequestRows & { readonly row: RequestView; readonly place: string }) {
	const { Icon, name, sessionName } = useInboxAsker(row);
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
	const wasPending = useRef(pending);
	useLayoutEffect(() => {
		if (wasPending.current !== pending) {
			(pending ? undo : open).current?.focus({ preventScroll: true });
			wasPending.current = pending;
		}
	}, [pending]);
	return (
		<li className={styles.item} data-coding-inbox-item={row.request}>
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
				<Stack gap="medium" align="stretch">
					<Stack direction="row" gap="medium" align="center">
						<Icon />
						<Stack align="stretch" gap="xxSmall" className={styles.source} id={sender}>
							<Text className={styles.name}>{name}</Text>
							<Location place={place} sessionName={sessionName} />
						</Stack>
						<div className={styles.actions}>
							<RequestAge at={row.outcome?.at ?? row.raisedAt} />
							<InboxActions
								row={row}
								line={sessionName ?? place}
								onDecline={canDecline ? () => declines.update(row.request, item, "undo") : undefined}
							/>
						</div>
					</Stack>
					<Button
						ref={open}
						className={styles.open}
						hierarchy="tertiary"
						data-coding-inbox-row={row.request}
						aria-describedby={sender}
						aria-current={!narrow && selected === row.request ? "true" : undefined}
						aria-haspopup={narrow ? "dialog" : undefined}
						onClick={() => select(row.request)}
					>
						<Text render={<span />} className={styles.summary}>
							{renderDescription(row)}
						</Text>
						{!row.outcome && row.why && (
							<Text render={<span />} className={styles.secondary}>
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

// The asking session can be in a different workspace. Show both names, without repeating the session.
function Location({ place, sessionName }: { readonly place: string; readonly sessionName: string | undefined }) {
	if (!sessionName) return <Text className={styles.path}>{place}</Text>;
	const suffix = ` › ${sessionName}`;
	const prefix = place === sessionName ? "" : place.endsWith(suffix) ? place.slice(0, -suffix.length) : place;
	return (
		<div className={styles.path}>
			{prefix && (
				<>
					<span className={styles.workspace}>{prefix}</span>
					<span aria-hidden="true"> › </span>
				</>
			)}
			<span className={styles.session} data-coding-inbox-session="">
				{sessionName}
			</span>
		</div>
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
