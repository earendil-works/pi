// Waiting groups requests by workspace. History keeps the Inbox’s original order.

import { Button, Chip, Heading } from "@earendil-works/elanor-react";
import type { RequestId, RequestView } from "@earendil-works/p4/v1";
import { InboxIcon, useMessages } from "@earendil-works/p4/v1/web";
import type { ReactNode } from "react";
import styles from "./inbox.module.css";
import type { useInboxPage } from "./inbox-data.ts";
import { InboxAsker, InboxEmpty, InboxError, inboxPlaceLabel, RequestAge } from "./inbox-parts.tsx";
import { messages } from "./messages.ts";

export function InboxList({
	list: { tab, current, read },
	renderDescription,
	select,
}: {
	readonly list: ReturnType<typeof useInboxPage>;
	readonly renderDescription: (row: RequestView) => ReactNode;
	readonly select: (request: RequestId, button: HTMLButtonElement) => void;
}) {
	const { t } = useMessages(messages);
	const item = (row: RequestView, group?: RequestView[]) => (
		<li key={row.request}>
			{group?.[0] === row && (
				<Heading className={styles.place} level={3} size={6}>
					{inboxPlaceLabel(row.place)}
				</Heading>
			)}
			<button
				aria-description={group && inboxPlaceLabel(row.place)}
				className={styles.row}
				data-coding-inbox-row={row.request}
				onClick={(event) => select(row.request, event.currentTarget)}
				type="button"
			>
				<InboxAsker request={row}>
					{(name) => (
						<>
							<strong className={styles.summary}>{renderDescription(row)}</strong>
							{row.outcome === null && row.why !== "" ? <span className={styles.preview}>{row.why}</span> : null}
							<RowContext name={name} row={row} grouped={group !== undefined} />
						</>
					)}
				</InboxAsker>
				<RequestAge at={row.outcome?.at ?? row.raisedAt} className={styles.age} />
			</button>
		</li>
	);
	return (
		<div className={styles.list} data-coding-inbox-list="">
			{current === undefined || current.kind === "loading" ? (
				<output>{t("loading")}</output>
			) : current.kind === "failed" ? (
				<InboxError onRetry={() => read()}>{t("inboxLoadFailed")}</InboxError>
			) : current.page.rows.length === 0 ? (
				<div className={styles.feedback} data-coding-inbox-empty="">
					<InboxEmpty icon={<InboxIcon />} level={3}>
						{t("inboxEmpty")}
					</InboxEmpty>
				</div>
			) : (
				<>
					<ul className={styles.rows}>
						{tab === "history"
							? current.page.rows.map((row) => item(row))
							: Array.from(Map.groupBy(current.page.rows, (row) => row.workspace).values(), (group) =>
									group.map((row) => item(row, group.length > 1 ? group : undefined)),
								)}
					</ul>
					{current.more === "failed" ? <InboxError>{t("inboxLoadFailed")}</InboxError> : null}
					{current.page.next === undefined || current.more === "preview" ? null : (
						<Button
							disabled={current.more === "loading"}
							hierarchy="secondary"
							onClick={() => read(current.page)}
						>
							{t(
								current.more === "loading" ? "loading" : current.more === "failed" ? "inboxRetry" : "inboxMore",
							)}
						</Button>
					)}
				</>
			)}
		</div>
	);
}

function RowContext({
	name,
	row,
	grouped,
}: {
	readonly name: string;
	readonly row: RequestView;
	readonly grouped: boolean;
}) {
	const { t } = useMessages(messages);
	const responses = row.answered + (row.declined ?? 0);
	const progress =
		row.outcome === null && row.rule.kind !== "first" && row.eligible > 1
			? t("inboxResponses", responses, row.eligible)
			: undefined;
	return (
		<span className={styles.contextLine}>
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
			<span className={styles.requestContext}>
				<span>{name}</span>
				{!grouped && <span>{inboxPlaceLabel(row.place)}</span>}
				{progress && <span>{progress}</span>}
			</span>
		</span>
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
