// Message search in the default Coding rail. The page resolves links by ID when followed.

import { Button, SearchDialog, SideNavigation, Text } from "@earendil-works/elanor-react";
import { Pi } from "@earendil-works/p4/v1";
import type { SearchHit } from "@earendil-works/p4/v1/search";
import { SearchField, useLinks, useMe, useMessages } from "@earendil-works/p4/v1/web";
import { TimeAgo } from "@earendil-works/p4/v1/web/sessions";
import { type ReactNode, useContext, useState } from "react";
import { RailDisplay } from "./app-frame.tsx";
import { codingRoute } from "./app-route.ts";
import { useMessageSearch } from "./message-search.ts";
import { messages } from "./messages.ts";
import { CodingApp } from "./plugin.ts";
import styles from "./rail.module.css";

/** Search sits above the ordinary rail, whose folds stay mounted while results are shown. */
export function RailSearch({ children }: { readonly children: ReactNode }) {
	const display = useContext(RailDisplay);
	const me = useMe();
	return (
		<SearchPanel person={me?.kind === "person" ? me.person : ""} visible={display !== "hidden"}>
			{children}
		</SearchPanel>
	);
}

/**
 * The search field above `children` (the rail) and its results. Another person's search starts empty, while the rail
 * stays mounted (apps.md, "The rail's extension points"): no key on the panel, whose change (the reader known once
 * `useMe` loads) would mount the whole rail anew, its folds and holds with it.
 */
function SearchPanel({
	person,
	visible,
	children,
}: {
	readonly person: string;
	readonly visible: boolean;
	readonly children: ReactNode;
}) {
	const { t } = useMessages(messages);
	const [search, setSearch] = useState({ person, value: "" });
	const value = search.person === person ? search.value : "";
	const setValue = (typed: string) => setSearch({ person, value: typed });
	const query = visible ? value.trim() : "";
	return (
		<>
			<div className={styles.find}>
				<SearchField
					autoFocus={false}
					clearLabel={t("clearSearch")}
					data={{ "data-coding-search": "" }}
					onChange={setValue}
					placeholder={t("searchMessages")}
					value={value}
				/>
			</div>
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
							<LiveMatch hit={hit} />
						</SideNavigation.Item>
					))}
				</SideNavigation.List>
			) : null}
		</div>
	);
}

/** The live result's action. Another placement can present MatchText with its own action. */
function LiveMatch({ hit }: { readonly hit: SearchHit }) {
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
