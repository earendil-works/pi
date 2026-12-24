// The Search messages page in the command menu. Its links open the matching transcript entries.

import { Button, Marker, SearchDialog, Stack, Strong, Text } from "@earendil-works/elanor-react";
import { foldName, Pi, QUERY_MAX } from "@earendil-works/pi-roam/v1";
import { ChatBubbleIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import { CommandResultContent, useCommandMenuQuery } from "@earendil-works/pi-roam/v1/web/commands";
import { TranscriptEntryLink } from "@earendil-works/pi-roam/v1/web/transcript";
import { type ReactNode, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { SearchHit } from "./contract.ts";
import { messageTerms, TOKEN } from "./message-query.ts";
import { useMessageSearch } from "./message-search.ts";
import { messages } from "./messages.ts";

/** The query stays editable in the command menu's field. Message hits link to their exact transcript entry. */
export function MessageResults() {
	const { t } = useMessages(messages);
	const input = useCommandMenuQuery().trim();
	const tooLong = input.length > QUERY_MAX;
	const query = tooLong ? "" : input;
	const { matches, retry } = useMessageSearch(query);
	const phrases = useMemo(
		() =>
			messageTerms(query)
				.map((term) => (term.match(TOKEN) ?? []).map(foldName))
				.filter((phrase) => phrase.length > 0),
		[query],
	);

	if (matches.kind === "failed")
		return (
			<SearchDialog.Message role="status">
				{t("searchUnavailable")}
				<Button density="compact" hierarchy="secondary" onClick={retry}>
					{t("searchRetry")}
				</Button>
			</SearchDialog.Message>
		);
	if (matches.kind !== "ready" || matches.hits.length === 0)
		return (
			<SearchDialog.Message role="status">
				{tooLong
					? t("messageTooLong", QUERY_MAX)
					: matches.kind === "idle"
						? t("messageSearchIdle")
						: matches.kind === "loading"
							? t("searching")
							: t("messageSearchEmpty")}
			</SearchDialog.Message>
		);
	return (
		<>
			<SearchDialog.Status>{t("searchMatches", matches.hits.length)}</SearchDialog.Status>
			{matches.hits.map((hit) => (
				<MessageResult key={`${hit.session}/${hit.conversation}/${hit.entry}`} hit={hit} phrases={phrases} />
			))}
		</>
	);
}

type QueryPhrases = readonly (readonly string[])[];

function MessageResult({ hit, phrases }: { readonly hit: SearchHit; readonly phrases: QueryPhrases }) {
	const { t } = useMessages(messages);
	const title = hit.place.title || t("sessionName");
	const path = hit.place.path
		.filter((place) => place.kind !== Pi.name && place.name)
		.map((place) => place.name)
		.join(" / ");
	const context = path ? ` · ${path}` : "";
	return (
		<TranscriptEntryLink session={hit.session} conversation={hit.conversation} entry={hit.entry}>
			{(href) => (
				<SearchDialog.Result data-search-hit="" data-pi-roam-reactivate="" href={href}>
					<CommandResultContent icon={<ChatBubbleIcon />} timestamp={hit.messageAt}>
						<Stack gap="xxSmall" align="stretch">
							<Text render={<Marker.Label />} data-search-title="" title={title + context}>
								{title}
								{context && (
									<SearchDialog.ResultContext data-search-path="">{context}</SearchDialog.ResultContext>
								)}
							</Text>
							<MessageExcerpt snippet={hit.snippet} phrases={phrases} />
						</Stack>
					</CommandResultContent>
				</SearchDialog.Result>
			)}
		</TranscriptEntryLink>
	);
}

/** Keep the lead-in unless Elanor's two-line limit would cut off the first match. Retry it on a wider screen. */
function MessageExcerpt({ snippet, phrases }: { readonly snippet: string; readonly phrases: QueryPhrases }) {
	const ref = useRef<HTMLSpanElement>(null);
	const [clippedAt, setClippedAt] = useState(0);
	useLayoutEffect(() => {
		const excerpt = ref.current;
		const match = excerpt?.querySelector("strong");
		if (!excerpt || !match) return;
		const fit = () => {
			if (clippedAt) {
				if (excerpt.clientWidth > clippedAt) setClippedAt(0);
			} else if (
				excerpt.scrollHeight > excerpt.clientHeight &&
				match.getBoundingClientRect().bottom > excerpt.getBoundingClientRect().bottom
			) {
				setClippedAt(excerpt.clientWidth);
			}
		};
		fit();
		const observer = new ResizeObserver(fit);
		observer.observe(excerpt);
		return () => observer.disconnect();
	}, [clippedAt]);
	return (
		<Text>
			<SearchDialog.ResultExcerpt ref={ref} data-search-excerpt="">
				{highlightSnippet(snippet, phrases, clippedAt > 0)}
			</SearchDialog.ResultExcerpt>
		</Text>
	);
}

/** Keep the excerpt's secondary color around each bold, primary-color match. */
function highlightSnippet(snippet: string, phrases: QueryPhrases, fromMatch: boolean): ReactNode {
	const tokens = [...snippet.matchAll(TOKEN)].map((match) => ({
		word: foldName(match[0]),
		start: match.index,
		end: match.index + match[0].length,
	}));
	const ranges: { start: number; end: number }[] = [];
	for (const [at, { start }] of tokens.entries()) {
		for (const phrase of phrases) {
			if (!phrase.every((word, offset) => tokens[at + offset]?.word === word)) continue;
			const end = tokens[at + phrase.length - 1]!.end;
			const previous = ranges.at(-1);
			// Phrases can overlap. Keep one bold span so each character is rendered once.
			if (previous !== undefined && start < previous.end) previous.end = Math.max(previous.end, end);
			else ranges.push({ start, end });
		}
	}
	const parts: ReactNode[] = [];
	let cursor = 0;
	for (const { start, end } of ranges) {
		parts.push(
			fromMatch && cursor === 0 && start > 0 ? "…\u00a0" : snippet.slice(cursor, start),
			<Text key={start} render={<span />}>
				<Strong>{snippet.slice(start, end)}</Strong>
			</Text>,
		);
		cursor = end;
	}
	parts.push(snippet.slice(cursor));
	return parts;
}
