// The composer's `@` suggestions: the workspace's people and, in a session, its agent, filtered by name prefix; then
// the groups other plugins' mention sources find (`MentionSources`: workspaces, sessions, models...). Picking a person
// replaces what was typed with a mention, picking anything else with its pill. The people come from the workspace's
// people list (`usePeople`: present, not hidden, read whole), held only while a trigger is typed: the list mounts with
// the match, and the sources render only then. Ported from p3's transcript plugin.

import { Composer, type ComposerSuggestionTrigger } from "@earendil-works/elanor-react";
import type { Party } from "@earendil-works/p4/v1";
import {
	PersonIcon,
	SmartToyIcon,
	useMessages,
	useMessageText,
	usePeople,
	useRegistry,
} from "@earendil-works/p4/v1/web";
import { useCallback, useMemo, useState } from "react";
import type { MessageChip } from "./chips.tsx";
import styles from "./composer.module.css";
import { type MentionItem, type MentionSource, MentionSources } from "./contract.web.ts";
import { messages } from "./messages.ts";
import { ReferenceIcon } from "./reference-pill.tsx";

type Mentionable = { readonly key: string; readonly party: "person" | "agent"; readonly name: string };

/** One row of the list: a person or an agent, or a source's item, under its group's heading. */
type Suggestion =
	| { readonly kind: "party"; readonly group: string; readonly key: string; readonly party: Mentionable }
	| { readonly kind: "item"; readonly group: string; readonly key: string; readonly item: MentionItem };

/** The triggers the list opens at, one array for the module: Elanor compares it by identity. */
const TRIGGERS: readonly ComposerSuggestionTrigger[] = [{ character: "@" }];

/**
 * How the session's agent is mentioned in the text the model reads. The agent party has no name, and the handle is the
 * same in every language, so it is not a catalog text.
 */
const AGENT_HANDLE = "pi";

/** At most this many items of one source show: the list stays short, typing narrows it. */
const PER_SOURCE = 5;

/** No sources (none contributed, or the registry not composed yet). */
const NO_SOURCES: readonly MentionSource[] = [];

/** The `@` suggestions for workspace `workspace`; renders inside a `Composer.Root`. */
export function MessageSuggestions(props: { readonly workspace: string }) {
	const match = Composer.useSuggestionMatch(TRIGGERS);
	// p4's people list follows whenever it is held (p3 watched a held list only while a trigger was typed): it is held
	// only while one is.
	return match === null ? null : <Matching match={match} workspace={props.workspace} />;
}

/** The suggestions while `match` (a typed `@` and what follows it) holds. */
function Matching(props: {
	readonly match: NonNullable<ReturnType<typeof Composer.useSuggestionMatch>>;
	readonly workspace: string;
}) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const { insert } = Composer.useActions<MessageChip>();
	const { match, workspace } = props;
	const list = usePeople(workspace);
	const sources = useRegistry(MentionSources) ?? NO_SOURCES;
	// Each source's latest items, by its key; the sources report them while the trigger is typed.
	const [found, setFound] = useState<ReadonlyMap<string, readonly MentionItem[]>>(new Map());
	const report = useCallback((key: string, items: readonly MentionItem[]) => {
		setFound((now) => (now.get(key) === items ? now : new Map(now).set(key, items)));
	}, []);
	const people = useMemo(
		() => (list.kind === "ready" ? mentionable(list.rows, workspace) : undefined),
		[list, workspace],
	);
	const results = useMemo(() => {
		if (people === undefined) return undefined;
		const query = match.query.toLowerCase();
		const peopleGroup = t("peopleAndAgents");
		const items: Suggestion[] = people
			.filter((one) => one.name.toLowerCase().startsWith(query))
			.map((party) => ({ kind: "party", group: peopleGroup, key: `party:${party.key}`, party }));
		for (const source of sources) {
			const group = text(source.title);
			for (const item of (found.get(source.key) ?? []).slice(0, PER_SOURCE)) {
				items.push({ kind: "item", group, key: `${source.key}:${item.key}`, item });
			}
		}
		return { match, items };
	}, [match, people, sources, found, t, text]);
	// The rows under their headings; each keeps its index into `results.items`.
	const groups = useMemo(() => {
		const out: { group: string; rows: { suggestion: Suggestion; index: number }[] }[] = [];
		for (const [index, suggestion] of (results?.items ?? []).entries()) {
			const last = out.at(-1);
			if (last?.group === suggestion.group) last.rows.push({ suggestion, index });
			else out.push({ group: suggestion.group, rows: [{ suggestion, index }] });
		}
		return out;
	}, [results]);
	return (
		<>
			{sources.map(({ key, Source }) => (
				<SourceSlot
					key={key}
					name={key}
					Source={Source}
					workspace={workspace}
					query={match.query}
					report={report}
				/>
			))}
			<Composer.Suggestions
				match={match}
				onItemPick={(picked, at, { event }) => {
					const chip: MessageChip =
						picked.kind === "party"
							? { kind: "mention", id: crypto.randomUUID(), label: picked.party.name, party: picked.party.party }
							: {
									kind: "ref",
									id: crypto.randomUUID(),
									label: picked.item.label,
									ref: picked.item.kind,
									tag: picked.item.tag,
								};
					insert(chip, { at: at.range, reason: "item-press", event, space: true });
				}}
				results={results}
			>
				<Composer.SuggestionStatus />
				<Composer.SuggestionPortal>
					<Composer.SuggestionPositioner>
						<Composer.SuggestionPopup className={styles.suggestions} data-suggestions="">
							<Composer.SuggestionList aria-label={t("suggestions")}>
								{groups.map(({ group, rows }) => (
									<Composer.SuggestionGroup key={group}>
										<Composer.SuggestionGroupLabel>{group}</Composer.SuggestionGroupLabel>
										{rows.map(({ suggestion, index }) => (
											<SuggestionRow index={index} key={suggestion.key} suggestion={suggestion} />
										))}
									</Composer.SuggestionGroup>
								))}
							</Composer.SuggestionList>
							<Composer.SuggestionEmpty>{t("nobodyFound")}</Composer.SuggestionEmpty>
						</Composer.SuggestionPopup>
					</Composer.SuggestionPositioner>
				</Composer.SuggestionPortal>
			</Composer.Suggestions>
		</>
	);
}

/** One source, rendered with its own report callback (made once per source, so the source's effects stay put). */
function SourceSlot(props: {
	readonly name: string;
	readonly Source: MentionSource["Source"];
	readonly workspace: string;
	readonly query: string;
	readonly report: (key: string, items: readonly MentionItem[]) => void;
}) {
	const { name, report, Source } = props;
	const onItems = useCallback((items: readonly MentionItem[]) => report(name, items), [name, report]);
	return <Source onItems={onItems} query={props.query} workspace={props.workspace} />;
}

/** A row of the list: a person or an agent by name, or a source's item with its hint. */
function SuggestionRow({ suggestion, index }: { readonly suggestion: Suggestion; readonly index: number }) {
	if (suggestion.kind === "party") {
		const { party } = suggestion;
		return (
			<Composer.SuggestionItem className={styles.suggestion} data-suggestion={party.name} index={index}>
				{party.party === "agent" ? <SmartToyIcon /> : <PersonIcon />}
				{party.name}
			</Composer.SuggestionItem>
		);
	}
	const { item } = suggestion;
	return (
		<Composer.SuggestionItem className={styles.suggestion} data-suggestion={item.label} index={index}>
			<ReferenceIcon kind={item.kind} />
			{item.label}
			{item.hint === undefined ? null : <span className={styles.suggestionHint}>{item.hint}</span>}
		</Composer.SuggestionItem>
	);
}

/** The fields of a people row that this list reads. */
type PeopleRow = { readonly party: Party; readonly name: string; readonly hidden: boolean };

/** Who in `rows` can be mentioned: the agent of session `workspace` first, then the visible people, in list order. */
function mentionable(rows: readonly PeopleRow[], workspace: string): readonly Mentionable[] {
	const people = rows.flatMap(({ party, name, hidden }): Mentionable[] =>
		!hidden && party.kind === "person" && name !== "" ? [{ key: party.person, party: "person", name }] : [],
	);
	const agent = rows.some(({ party, hidden }) => !hidden && party.kind === "agent" && party.session === workspace);
	return agent ? [{ key: "agent", party: "agent", name: AGENT_HANDLE }, ...people] : people;
}
