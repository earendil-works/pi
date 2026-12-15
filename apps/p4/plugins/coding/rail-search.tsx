// Message search in the default Coding rail. The page resolves links by ID when followed.

import { Button, IconButton, Search, SearchDialog, SideNavigation, Text } from "@earendil-works/elanor-react";
import { Pi, QUERY_MAX } from "@earendil-works/p4/v1";
import type { SearchHit } from "@earendil-works/p4/v1/search";
import { CloseIcon, useLinks, useMe, useMessages } from "@earendil-works/p4/v1/web";
import { type Route, useRoute } from "@earendil-works/p4/v1/web/kit";
import { TimeAgo } from "@earendil-works/p4/v1/web/sessions";
import { type ReactNode, useContext, useRef, useState } from "react";
import { RailDisplay } from "./app-frame.tsx";
import { addressedMessage, codingRoute } from "./app-route.ts";
import { useMessageSearch } from "./message-search.ts";
import { messages } from "./messages.ts";
import { CodingApp } from "./plugin.ts";
import styles from "./rail.module.css";

/** Search sits above the ordinary rail, whose folds stay mounted while results are shown. */
export function RailSearch({ children }: { readonly children: ReactNode }) {
	const display = useContext(RailDisplay);
	const me = useMe();
	return (
		<SearchPanel key={me?.kind === "person" ? me.person : ""} visible={display !== "hidden"}>
			{children}
		</SearchPanel>
	);
}

function SearchPanel({ visible, children }: { readonly visible: boolean; readonly children: ReactNode }) {
	const { t } = useMessages(messages);
	const [value, setValue] = useState("");
	const input = useRef<HTMLInputElement>(null);
	const query = visible ? value.trim() : "";
	const clear = () => {
		setValue("");
		input.current?.focus();
	};
	return (
		<>
			<Search
				aria-label={t("searchMessages")}
				data-coding-search=""
				endAdornment={
					value === "" ? undefined : (
						<IconButton aria-label={t("clearSearch")} density="compact" hierarchy="tertiary" onClick={clear}>
							<CloseIcon />
						</IconButton>
					)
				}
				maxLength={QUERY_MAX}
				onChange={(event) => setValue(event.currentTarget.value)}
				onKeyDown={(event) => {
					if (event.key !== "Escape" || value === "" || event.nativeEvent.isComposing) return;
					event.preventDefault();
					event.stopPropagation();
					clear();
				}}
				placeholder={t("searchMessages")}
				ref={input}
				type="search"
				value={value}
			/>
			<div className={styles.browse} data-coding-browse="" hidden={query !== ""}>
				{children}
			</div>
			<SearchResults query={query} />
		</>
	);
}

function SearchResults({ query }: { readonly query: string }) {
	const { t } = useMessages(messages);
	const { matches, retry } = useMessageSearch(query);
	const address = useRoute();
	const words =
		matches.kind === "idle"
			? ""
			: matches.kind === "loading"
				? t("searching")
				: matches.kind === "failed"
					? t("searchUnavailable")
					: matches.kind === "ready" && matches.hits.length > 0
						? t("searchMatches", matches.hits.length)
						: t("searchEmpty");
	return (
		<div className={styles.searchResults} data-idle={matches.kind === "idle" ? "" : undefined}>
			{query !== "" ? <Text className={styles.searchHint}>{t("searchCoverage")}</Text> : null}
			<Text className={styles.searchHint} role="status">
				{words}
			</Text>
			{matches.kind === "failed" ? (
				<div className={styles.searchFailure}>
					<Button density="compact" hierarchy="secondary" onClick={retry}>
						{t("searchRetry")}
					</Button>
				</div>
			) : null}
			{matches.kind === "ready" && matches.hits.length > 0 ? (
				<SideNavigation.List aria-label={t("searchMessages")}>
					{matches.hits.map((hit) => (
						<SideNavigation.Item key={`${hit.session}/${hit.conversation}/${hit.entry}`}>
							<LiveMatch hit={hit} address={address} />
						</SideNavigation.Item>
					))}
				</SideNavigation.List>
			) : null}
		</div>
	);
}

/** The live result's action. Another placement can present MatchText with its own action. */
function LiveMatch({ hit, address }: { readonly hit: SearchHit; readonly address: Route }) {
	const links = useLinks();
	const drawer = useContext(RailDisplay) === "drawer";
	const message = { kind: "message", conversation: hit.conversation, entry: hit.entry } as const;
	const target = { kind: "workspace", workspace: hit.session } as const;
	const to = { kind: "app", app: CodingApp, piece: codingRoute.format(message) } as const;
	const here = addressedMessage(hit.session, message, address) !== undefined;
	return (
		<SideNavigation.Link
			className={styles.match}
			data-coding-search-hit=""
			href={links.href(target, to)}
			onClick={(event) => {
				if (!here || event.defaultPrevented || event.button !== 0) return;
				if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
				event.preventDefault();
				// From the drawer, the first same-address move closes the sheet stack. The history owner queues the
				// next move behind that traversal, then renews the canonical screen in place, as on the sidebar.
				if (drawer) links.open(target, to);
				links.open(target, to);
			}}
		>
			<MatchText hit={hit} />
		</SideNavigation.Link>
	);
}

function MatchText({ hit }: { readonly hit: SearchHit }) {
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
				{hit.snippet}
			</SearchDialog.ResultExcerpt>
		</span>
	);
}
