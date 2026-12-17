// The Inbox's list and cursor. A new read generation replaces the page and its outstanding cursor.

import { Button, Chip, Heading } from "@earendil-works/elanor-react";
import type { RequestId, RequestInboxPage, RequestView, Static } from "@earendil-works/p4/v1";
import { useMessages } from "@earendil-works/p4/v1/web";
import { type ReactNode, useEffect, useRef, useState } from "react";
import styles from "./inbox.module.css";
import { InboxAsker, InboxEmpty, InboxError, InboxIcon, inboxPlaceLabel, RequestAge } from "./inbox-parts.tsx";
import { messages } from "./messages.ts";

type InboxPage = Static<typeof RequestInboxPage>;

type PageRead =
	| { kind: "loading" }
	| { kind: "failed" }
	| { kind: "ready"; page: InboxPage; more: "idle" | "loading" | "failed" };

export function InboxList({
	load,
	renderDescription,
	select,
	count,
	countFailed,
	retryCount,
	focusHeading,
}: {
	readonly load: (after?: RequestId) => Promise<InboxPage | undefined>;
	readonly renderDescription: (row: RequestView) => ReactNode;
	readonly select: (request: RequestId) => void;
	readonly count: number | undefined;
	readonly countFailed: boolean;
	readonly retryCount: () => void;
	readonly focusHeading: boolean;
}) {
	const { t, locale } = useMessages(messages);
	const heading = useRef<HTMLHeadingElement>(null);
	useEffect(() => {
		if (focusHeading) heading.current?.focus();
	}, [focusHeading]);
	const [shown, setShown] = useState<{ load: typeof load; value: PageRead }>();
	const current = shown?.load === load ? shown.value : undefined;
	const inFlight = useRef<object>(undefined);
	const read = (after?: RequestId, previous?: InboxPage) => {
		const token = {};
		inFlight.current = token;
		setShown({
			load,
			value: previous === undefined ? { kind: "loading" } : { kind: "ready", page: previous, more: "loading" },
		});
		void load(after).then((page) => {
			if (inFlight.current !== token) return;
			inFlight.current = undefined;
			const value: PageRead =
				page === undefined
					? previous === undefined
						? { kind: "failed" }
						: { kind: "ready", page: previous, more: "failed" }
					: {
							kind: "ready",
							more: "idle",
							page: previous === undefined ? page : { ...page, rows: [...previous.rows, ...page.rows] },
						};
			setShown({ load, value });
		});
	};
	// biome-ignore lint/correctness/useExhaustiveDependencies: `load` identifies this generation. The initial read has no cursor.
	useEffect(() => {
		let active = true;
		queueMicrotask(() => {
			if (active) read();
		});
		return () => {
			active = false;
			inFlight.current = undefined;
		};
	}, [load]);
	return (
		<div className={styles.list} data-coding-inbox-list="">
			<div className={styles.listHeader}>
				{count === undefined ? null : (
					<Chip.Root
						data-coding-inbox-count=""
						density="compact"
						semantic={count === 0 ? "neutral" : "warning"}
						variant="soft"
					>
						<Chip.Label>{new Intl.NumberFormat(locale).format(count)}</Chip.Label>
					</Chip.Root>
				)}
				<h2 className={styles.listLabel} ref={heading} tabIndex={-1}>
					{t("inboxWaiting")}
				</h2>
			</div>
			{countFailed ? <InboxError onRetry={retryCount}>{t("inboxCountFailed")}</InboxError> : null}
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
						{current.page.rows.map((row, at, rows) => {
							const place = inboxPlaceLabel(row.place);
							return (
								<li key={row.request}>
									{/* Keep the server's newest-first order, labelling each run of requests from the same place. */}
									{rows[at - 1]?.workspace === row.workspace ? null : (
										<Heading className={styles.place} level={3} size={6}>
											{place}
										</Heading>
									)}
									<button
										aria-description={place}
										className={styles.row}
										data-coding-inbox-row={row.request}
										onClick={() => select(row.request)}
										type="button"
									>
										<InboxAsker request={row} summary={renderDescription(row)}>
											{row.why === "" ? null : <span className={styles.preview}>{row.why}</span>}
										</InboxAsker>
										<RequestAge at={row.raisedAt} className={styles.age} />
									</button>
								</li>
							);
						})}
					</ul>
					{current.more === "failed" ? <InboxError>{t("inboxLoadFailed")}</InboxError> : null}
					{current.page.next === undefined ? null : (
						<Button
							disabled={current.more === "loading"}
							hierarchy="secondary"
							onClick={() => {
								if (inFlight.current === undefined) read(current.page.next, current.page);
							}}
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
