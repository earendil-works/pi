// Coding supplies the Inbox requester and navigation. The request's plugin supplies the form.

import { Button, ButtonLink, Link, Stack } from "@earendil-works/elanor-react";
import type { RequestId, RequestView } from "@earendil-works/pi-roam/v1";
import {
	ChevronLeftIcon,
	InfoIcon,
	RequestSheet,
	useMessages,
	useNarrowViewport,
	type useRequest,
} from "@earendil-works/pi-roam/v1/web";
import { TranscriptEntryLink } from "@earendil-works/pi-roam/v1/web/transcript";
import { type ReactNode, useEffect, useRef } from "react";
import styles from "./inbox.module.css";
import { InboxEmpty, InboxError, InboxSource, RequestAge, requestEntry, useInboxSource } from "./inbox-parts.tsx";
import { messages } from "./messages.ts";

export function InboxDetail({
	request,
	state,
	onBack,
}: {
	readonly request: RequestId;
	readonly state: ReturnType<typeof useRequest>;
	/** Direct links have no sheet to close. */
	readonly onBack?: () => void;
}) {
	// The last read stays shown while a reread is on its way (`shown`): the requester line doesn't flash.
	const { shown: view, unavailable, failed, retry } = state;
	const { t } = useMessages(messages);
	const back = useRef<HTMLButtonElement>(null);
	useEffect(() => back.current?.focus(), []);
	const detail = (content: ReactNode) => (
		<Stack align="stretch" gap="large" className={styles.detail} data-coding-inbox-detail={request}>
			{onBack && (
				<Button
					className={styles.back}
					hierarchy="tertiary"
					iconStart={<ChevronLeftIcon />}
					onClick={onBack}
					ref={back}
				>
					{t("inboxBack")}
				</Button>
			)}
			{content}
		</Stack>
	);
	if (unavailable)
		return detail(<InboxEmpty icon={<InfoIcon aria-hidden="true" />}>{t("requestUnavailable")}</InboxEmpty>);
	if (failed) return detail(<InboxError onRetry={retry}>{t("requestLoadFailed")}</InboxError>);
	return detail(
		<RequestSheet
			state={state}
			requester={view && <Requester view={view} fresh={state.view !== undefined} icon={state.icon} />}
		/>,
	);
}

/** Who asked and when; the way to its session only on a fresh read (`fresh`): the last read's address may be stale. */
function Requester({
	view,
	fresh,
	icon,
}: {
	readonly view: RequestView;
	readonly fresh: boolean;
	readonly icon: ReturnType<typeof useRequest>["icon"];
}) {
	const { t } = useMessages(messages);
	const source = useInboxSource();
	const entry = fresh ? requestEntry(view) : undefined;
	const narrow = useNarrowViewport();
	return (
		<InboxSource
			source={source(view)}
			icon={icon}
			metadata={
				<>
					{view.outcome === null ? (
						<RequestAge at={view.raisedAt} />
					) : (
						<time dateTime={new Date(view.outcome.at).toISOString()}>{t("inboxClosedAt", view.outcome.at)}</time>
					)}
					{entry && (
						<TranscriptEntryLink {...entry}>
							{(href) => (
								<>
									<span aria-hidden="true"> · </span>
									{narrow ? (
										<ButtonLink hierarchy="tertiary" density="compact" href={href}>
											{t("inboxOpenSession")}
										</ButtonLink>
									) : (
										<Link href={href} variant="inherit">
											{t("inboxOpenSession")}
										</Link>
									)}
								</>
							)}
						</TranscriptEntryLink>
					)}
				</>
			}
		/>
	);
}
