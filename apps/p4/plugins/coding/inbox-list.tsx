// Both tabs keep the Inbox's newest-first order across pages.

import { Chip } from "@earendil-works/elanor-react";
import type { RequestId, RequestView } from "@earendil-works/p4/v1";
import { ActionRow, ChoiceRow, InboxIcon, RowList, useMessages } from "@earendil-works/p4/v1/web";
import type { ReactNode } from "react";
import styles from "./inbox.module.css";
import type { useInboxPage } from "./inbox-data.ts";
import { InboxEmpty, InboxError, RequestAge, useInboxAsker, useInboxPlace } from "./inbox-parts.tsx";
import { messages } from "./messages.ts";

type RequestRows = {
	readonly renderDescription: (row: RequestView) => ReactNode;
	readonly select: (request: RequestId) => void;
};

/** A tab's loaded requests, with a single action for the next page or its retry. */
export function InboxList({
	list: { current, read },
	renderDescription,
	select,
}: RequestRows & { readonly list: ReturnType<typeof useInboxPage> }) {
	const { t } = useMessages(messages);
	const place = useInboxPlace();
	if (!current || current.kind === "loading") return <output>{t("loading")}</output>;
	if (current.kind === "failed") return <InboxError onRetry={() => read()}>{t("inboxLoadFailed")}</InboxError>;
	const { page, more } = current;
	if (page.rows.length === 0)
		return (
			<div data-coding-inbox-empty="">
				<InboxEmpty icon={<InboxIcon />}>{t("inboxEmpty")}</InboxEmpty>
			</div>
		);
	return (
		<div className={styles.list} data-coding-inbox-list="">
			<RowList>
				{page.rows.map((row) => (
					<RequestRow
						key={row.request}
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
	place,
	renderDescription,
	select,
}: RequestRows & { readonly row: RequestView; readonly place: string }) {
	const { Icon, name, sessionName } = useInboxAsker(row);
	// A request for access can target a different workspace than the session that asked.
	const showSession = sessionName && place !== sessionName && !place.endsWith(` › ${sessionName}`);
	const { t } = useMessages(messages);
	const responses = row.answered + (row.declined ?? 0);
	const progress =
		row.outcome === null && row.rule.kind !== "first" && row.eligible > 1
			? t("inboxResponses", responses, row.eligible)
			: undefined;
	return (
		<ChoiceRow
			data={{ "data-coding-inbox-row": row.request }}
			Icon={Icon}
			name={renderDescription(row)}
			description={
				<>
					{row.outcome === null && row.why !== "" && <span className={styles.preview}>{row.why}</span>}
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
							<span>{place}</span>
							{showSession && <span>{sessionName}</span>}
							{progress && <span>{progress}</span>}
						</span>
					</span>
				</>
			}
			end={<RequestAge at={row.outcome?.at ?? row.raisedAt} />}
			onChoose={() => select(row.request)}
		/>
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
