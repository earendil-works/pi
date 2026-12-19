// The rail opens the same menu as Cmd+K. Only its Search messages page asks the global message index.

import { Button, Marker, SearchDialog, Stack, Strong, Text } from "@earendil-works/elanor-react";
import { foldName, Pi, QUERY_MAX, wordsOf } from "@earendil-works/p4/v1";
import type { SearchHit } from "@earendil-works/p4/v1/search";
import { ChatBubbleIcon, useLinks, useMessages } from "@earendil-works/p4/v1/web";
import { CommandMenuButton, CommandResultContent, useCommandMenuQuery } from "@earendil-works/p4/v1/web/commands";
import { type ReactNode, useContext, useLayoutEffect, useMemo, useRef, useState } from "react";
import { RailDisplay } from "./app-frame.tsx";
import { codingRoute } from "./app-route.ts";
import { useMessageSearch } from "./message-search.ts";
import { messages } from "./messages.ts";
import { CodingApp } from "./plugin.ts";

/** The drawer closes before the menu opens. The button token renders nothing when no plugin provides it. */
export function SearchSection() {
	const frame = useContext(RailDisplay);
	return <CommandMenuButton onPress={frame.kind === "drawer" ? frame.close : undefined} />;
}

/** The query stays editable in the command menu's field. Message hits link to their exact transcript entry. */
export function MessageResults() {
	const { t } = useMessages(messages);
	const query = useCommandMenuQuery().trim();
	const tooLong = query.length > QUERY_MAX;
	const { matches, retry } = useMessageSearch(tooLong ? "" : query);
	// Message search treats each whitespace-separated term as a literal token or phrase.
	const phrases = useMemo(
		() => (query.replaceAll("\0", " ").match(/\S+/g) ?? []).map(wordsOf).filter((phrase) => phrase.length > 0),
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
	const links = useLinks();
	const { t } = useMessages(messages);
	const message = { kind: "message", conversation: hit.conversation, entry: hit.entry } as const;
	const target = { kind: "workspace", workspace: hit.session } as const;
	const to = { kind: "app", app: CodingApp, piece: codingRoute.format(message) } as const;
	const title = hit.place.title || t("sessionName");
	const path = hit.place.path
		.filter((place) => place.kind !== Pi.name && place.name)
		.map((place) => place.name)
		.join(" / ");
	const context = path ? ` · ${path}` : "";
	return (
		<SearchDialog.Result data-coding-search-hit="" data-p4-reactivate="" href={links.href(target, to)}>
			<CommandResultContent icon={<ChatBubbleIcon />} timestamp={hit.messageAt}>
				<Stack gap="xxSmall" align="stretch">
					<Text render={<Marker.Label />} data-coding-search-title="" title={title + context}>
						{title}
						{context && (
							<SearchDialog.ResultContext data-coding-search-path="">{context}</SearchDialog.ResultContext>
						)}
					</Text>
					<MessageExcerpt snippet={hit.snippet} phrases={phrases} />
				</Stack>
			</CommandResultContent>
		</SearchDialog.Result>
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
			<SearchDialog.ResultExcerpt ref={ref} data-coding-search-excerpt="">
				{highlightSnippet(snippet, phrases, clippedAt > 0)}
			</SearchDialog.ResultExcerpt>
		</Text>
	);
}

/** Keep the excerpt's secondary color around each bold, primary-color match. */
function highlightSnippet(snippet: string, phrases: QueryPhrases, fromMatch: boolean): ReactNode {
	const tokens = [...snippet.matchAll(/[\p{L}\p{N}][\p{L}\p{N}\p{M}]*/gu)].map((match) => ({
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
