// Session and message search in the default Coding rail. The page resolves links by ID when followed.

import { Button, Search, SearchDialog, SideNavigation, Stack, Text } from "@earendil-works/elanor-react";
import {
	compareNames,
	foldName,
	matches,
	PI_WORKSPACE,
	Pi,
	QUERY_MAX,
	type RolePlaceRow,
	RolePlaces,
	wordsOf,
} from "@earendil-works/p4/v1";
import type { SearchHit } from "@earendil-works/p4/v1/search";
import { SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import {
	CloseIcon,
	ExpandMoreIcon,
	namedContext,
	SearchIcon,
	useHeld,
	useLinks,
	useMe,
	useMessages,
} from "@earendil-works/p4/v1/web";
import { TimeAgo } from "@earendil-works/p4/v1/web/sessions";
import { type ReactNode, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { RailDisplay, RailScroll } from "./app-frame.tsx";
import { codingRoute } from "./app-route.ts";
import { useMessageSearch } from "./message-search.ts";
import { messages } from "./messages.ts";
import { CodingApp, codingPlugin } from "./plugin.ts";
import styles from "./rail.module.css";
import { RailIconButton } from "./rail-icon-button.tsx";

/** A replacement rail without the search field has no trigger for it. */
const OpenSearch = namedContext<((button: HTMLButtonElement) => void) | undefined>(
	codingPlugin.id("open-search"),
	undefined,
);

/** Search is an ordinary header contribution. Only the rail containing the field owns the query and scroll position. */
export function SearchSection() {
	const open = useContext(OpenSearch);
	const { t } = useMessages(messages);
	if (open === undefined) return null;
	return (
		<RailIconButton
			data-coding-search-toggle=""
			label={t("searchSessions")}
			onClick={(event) => open(event.currentTarget)}
			side="bottom"
		>
			<SearchIcon />
		</RailIconButton>
	);
}

/** The field replaces the header. A nonblank query replaces the root's actions and list together. */
export function RailSearch({
	header,
	actions,
	children,
}: {
	readonly header: ReactNode;
	readonly actions: ReactNode;
	readonly children: ReactNode;
}) {
	const { kind: display } = useContext(RailDisplay);
	const visible = display !== "hidden";
	const me = useMe();
	const person = me?.kind === "person" ? me.person : "";
	const { t } = useMessages(messages);
	const scroller = useContext(RailScroll);
	const searchBar = useRef<HTMLDivElement>(null);
	const trigger = useRef<HTMLButtonElement>(null);
	const returnFocus = useRef(false);
	const browsePosition = useRef<{ readonly element: HTMLDivElement; readonly top: number }>(undefined);
	const [search, setSearch] = useState<{ readonly person: string; readonly value: string }>();
	// Another reader starts with search closed without remounting the rail and its folds.
	const active = search?.person === person ? search : undefined;
	const open = active !== undefined;
	const value = active?.value ?? "";
	const query = visible ? value.trim() : "";
	const hasQuery = query !== "";
	useEffect(() => {
		const bar = searchBar.current;
		if (!visible || !open || hasQuery || bar === null) return;
		const { ownerDocument } = bar;
		// Dismiss on click so the outside target receives its action and keeps its focus.
		const dismiss = (event: MouseEvent) => {
			if (!event.composedPath().includes(bar)) setSearch(undefined);
		};
		ownerDocument.addEventListener("click", dismiss, true);
		return () => ownerDocument.removeEventListener("click", dismiss, true);
	}, [visible, open, hasQuery]);
	useLayoutEffect(() => {
		if (!open && returnFocus.current) {
			returnFocus.current = false;
			trigger.current?.focus({ preventScroll: true });
		}
		const position = browsePosition.current;
		if (!visible || hasQuery || position === undefined) return;
		position.element.scrollTop = position.top;
		if (!open) browsePosition.current = undefined;
	}, [open, hasQuery, visible]);
	const showSearch = useCallback(
		(button: HTMLButtonElement) => {
			trigger.current = button;
			// Focusing the field or bringing its caret into view can scroll the list before the query changes.
			const element = scroller?.current;
			if (element != null) browsePosition.current = { element, top: element.scrollTop };
			setSearch({ person, value: "" });
		},
		[person, scroller],
	);
	const close = () => {
		returnFocus.current = true;
		setSearch(undefined);
	};
	return (
		<>
			<Stack
				align="stretch"
				direction="column"
				gap="small"
				onKeyDown={(event) => {
					if (!open || event.key !== "Escape" || event.defaultPrevented || event.nativeEvent.isComposing) return;
					event.preventDefault();
					event.stopPropagation();
					close();
				}}
			>
				<Stack align="stretch" gap="medium">
					{/* Keep contributions mounted while the query takes the header's place. */}
					<Stack
						align="center"
						className={`${styles.controls} ${styles.actions}`}
						data-coding-rail-actions=""
						direction="row"
						gap="small"
						hidden={open}
						wrap="wrap"
					>
						<OpenSearch.Provider value={showSearch}>{header}</OpenSearch.Provider>
					</Stack>
					{open ? (
						<Stack
							align="center"
							className={`${styles.controls} ${styles.searchBar}`}
							direction="row"
							gap="xSmall"
							ref={searchBar}
						>
							<Search
								aria-label={t("searchSessions")}
								autoFocus
								data-coding-search=""
								density={display === "drawer" ? "default" : "compact"}
								maxLength={QUERY_MAX}
								onValueChange={(value) => setSearch({ person, value })}
								placeholder={t("searchSessions")}
								rootClassName={styles.searchField}
								value={value}
							/>
							<RailIconButton data-coding-search-close="" label={t("closeSearch")} onClick={close} side="bottom">
								<CloseIcon />
							</RailIconButton>
						</Stack>
					) : null}
					{hasQuery ? null : actions}
				</Stack>
				{open ? <SearchResults query={query} /> : null}
			</Stack>
			<div className={styles.browse} data-coding-browse="" hidden={hasQuery}>
				{children}
			</div>
		</>
	);
}

const SESSION_PLACES = {
	under: PI_WORKSPACE,
	kind: SessionWorkspace.name,
	containers: false,
	makes: "",
	activity: true,
};
const READ_LIST = ["list"] as const;
const SESSION_PAGE = 12;

function SearchResults({ query }: { readonly query: string }) {
	const { t } = useMessages(messages);
	const places = useHeld(RolePlaces, query === "" ? undefined : SESSION_PLACES, READ_LIST);
	const rows = places.kind === "ready" ? places.held.data.list.rows : undefined;
	const sessions = useMemo(() => {
		const words = wordsOf(query);
		return words.length === 0 ? undefined : rows?.filter((row) => matches(row.name, words)).sort(compareNames);
	}, [query, rows]);
	const { matches: messagesFound, retry } = useMessageSearch(query);
	// Message search treats each whitespace-separated term as a literal token or phrase.
	const phrases = useMemo(
		() => (query.replaceAll("\0", " ").match(/\S+/g) ?? []).map(wordsOf).filter((phrase) => phrase.length > 0),
		[query],
	);
	// Hold fast message hits until titles are known, so a title never jumps in above an already visible hit.
	const awaitingSessions = query !== "" && places.kind === "loading";
	const hasSessionMatches = sessions !== undefined && sessions.length > 0;
	const hasMessageMatches = !awaitingSessions && messagesFound.kind === "ready" && messagesFound.hits.length > 0;
	const messagesEmpty = messagesFound.kind === "ready" && messagesFound.hits.length === 0;
	const onlySessionMatches = hasSessionMatches && messagesEmpty;
	const words =
		messagesFound.kind === "idle" || onlySessionMatches
			? ""
			: awaitingSessions || messagesFound.kind === "loading"
				? t("searching")
				: messagesFound.kind === "failed"
					? t("searchUnavailable")
					: hasMessageMatches
						? t("searchMatches", messagesFound.hits.length)
						: t(places.kind === "ready" ? "searchEmpty" : "messageSearchEmpty");
	return (
		<div className={styles.searchResults} data-idle={messagesFound.kind === "idle" ? "" : undefined}>
			{hasSessionMatches ? <SessionMatches key={query} rows={sessions} /> : null}
			{query !== "" && places.kind === "failed" ? (
				<Text className={styles.searchHint}>{t("sessionSearchUnavailable")}</Text>
			) : null}
			<Stack
				align={hasMessageMatches ? "center" : "stretch"}
				className={styles.searchSummary}
				direction={hasMessageMatches ? "row" : "column"}
				gap={hasMessageMatches ? "auto" : "small"}
				hidden={onlySessionMatches}
				wrap={hasMessageMatches ? "wrap" : undefined}
			>
				{query !== "" && !awaitingSessions && !messagesEmpty ? (
					<SideNavigation.GroupLabel className={styles.searchLabel}>
						{t("messageSearchResults")}
					</SideNavigation.GroupLabel>
				) : null}
				<Text className={styles.searchHint} role="status">
					{words}
				</Text>
			</Stack>
			{!awaitingSessions && messagesFound.kind === "failed" ? (
				<div className={styles.searchFailure}>
					<Button className={styles.searchAction} density="compact" hierarchy="secondary" onClick={retry}>
						{t("searchRetry")}
					</Button>
				</div>
			) : null}
			{hasMessageMatches ? (
				<SideNavigation.List aria-label={t("messageSearchResults")}>
					{messagesFound.hits.map((hit) => (
						<SideNavigation.Item key={`${hit.session}/${hit.conversation}/${hit.entry}`}>
							<LiveMatch hit={hit} phrases={phrases} />
						</SideNavigation.Item>
					))}
				</SideNavigation.List>
			) : null}
		</div>
	);
}

function SessionMatches({ rows }: { readonly rows: readonly RolePlaceRow[] }) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const [shown, setShown] = useState(SESSION_PAGE);
	return (
		<Stack align="stretch" direction="column" gap="xSmall">
			<SideNavigation.List aria-label={t("sessionSearchResults")}>
				{rows.slice(0, shown).map(({ workspace, name, activity }) => (
					<SideNavigation.Item key={workspace}>
						<SideNavigation.Link
							className={`${styles.match} ${styles.sessionMatch}`}
							data-coding-session-match=""
							href={links.href({ kind: "workspace", workspace })}
						>
							<span className={styles.matchBody}>
								<span className={styles.matchHeading}>
									<span className={styles.matchTitle}>{name}</span>
									{activity === undefined ? null : (
										<TimeAgo
											at={activity.touchedAt}
											className={styles.matchTime}
											data-coding-session-match-time=""
										/>
									)}
								</span>
							</span>
						</SideNavigation.Link>
					</SideNavigation.Item>
				))}
			</SideNavigation.List>
			{shown < rows.length ? (
				<Button
					className={styles.moreSessions}
					data-coding-more-sessions=""
					density="compact"
					hierarchy="tertiary"
					iconEnd={<ExpandMoreIcon />}
					onClick={() => setShown(shown + SESSION_PAGE)}
				>
					{t("moreSessionMatches")}
				</Button>
			) : null}
		</Stack>
	);
}

type QueryPhrases = readonly (readonly string[])[];

/** The live result's action. Another placement can present MatchText with its own action. */
function LiveMatch({ hit, phrases }: { readonly hit: SearchHit; readonly phrases: QueryPhrases }) {
	const links = useLinks();
	const message = { kind: "message", conversation: hit.conversation, entry: hit.entry } as const;
	const target = { kind: "workspace", workspace: hit.session } as const;
	const to = { kind: "app", app: CodingApp, piece: codingRoute.format(message) } as const;
	return (
		<SideNavigation.Link
			className={styles.match}
			data-coding-search-hit=""
			data-p4-reactivate=""
			href={links.href(target, to)}
		>
			<MatchText hit={hit} phrases={phrases} />
		</SideNavigation.Link>
	);
}

function MatchText({ hit, phrases }: { readonly hit: SearchHit; readonly phrases: QueryPhrases }) {
	const path = hit.place.path
		.filter((place) => place.kind !== Pi.name)
		.map((place) => place.name)
		.join(" / ");
	return (
		<span className={styles.matchBody}>
			<span className={styles.matchHeading}>
				<span className={styles.matchTitle} data-coding-search-title="">
					{hit.place.title}
				</span>
				<TimeAgo at={hit.messageAt} className={styles.matchTime} data-coding-search-time="" />
			</span>
			{path === "" ? null : (
				<SearchDialog.ResultContext className={styles.matchPath}>{path}</SearchDialog.ResultContext>
			)}
			<SearchDialog.ResultExcerpt className={styles.matchSnippet} data-coding-search-excerpt="">
				{highlightSnippet(hit.snippet, phrases)}
			</SearchDialog.ResultExcerpt>
		</span>
	);
}

/** Keep the first hit near the start of the clamped preview and bold whole folded matches. */
function highlightSnippet(snippet: string, phrases: QueryPhrases): ReactNode {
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
	const [first, ...later] = ranges;
	if (first === undefined) return snippet;
	const parts: ReactNode[] = [
		<span className={styles.matchLead} key={first.start}>
			{first.start > 16 ? "… " : snippet.slice(0, first.start)}
			<strong>{snippet.slice(first.start, first.end)}</strong>
		</span>,
	];
	let cursor = first.end;
	for (const { start, end } of later) {
		parts.push(snippet.slice(cursor, start), <strong key={start}>{snippet.slice(start, end)}</strong>);
		cursor = end;
	}
	parts.push(snippet.slice(cursor));
	return parts;
}
