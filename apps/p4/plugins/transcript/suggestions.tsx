// The composer's completions (target §18, "Completions"): every `suggestions` entry of `ComposerParts`, matched with
// one `useSuggestionMatch` over every contributed trigger (Elanor allows one list per root); the entries of the typed
// trigger's character merge into one list (a conflicting entry was left out where the registry composes,
// `composer-parts.ts`). A mentions entry renders the `Source` of every mention type it completes (purpose `insert`)
// once per place the completions look in (`scopes`: the composer's own first, then those its chips add,
// `chip-scopes.ts`), an item two places found shown once (by its key); a plain entry renders its own once, in the
// composer's own place; each source reports per query. A report for another query than the current one (a late answer)
// or from a source no longer rendered (one from before a reload) is obsolete and dropped. The list answers the current
// query once every source has reported for it (a server source reports `done: false` at once), and keeps the last list
// (stale) until then. Groups come in a
// fixed order: people and agents, things here, then the others in plugin order; a group that arrives late joins below
// the groups shown, so it never moves what Enter picks. Within a group by score, then label; 5 per group (3 on a
// phone), 12 (6) for a group answering a path's step (`Found.step`: a folder's entries). A failed search says why in
// place of "Nothing found" (`Found.error`). Nothing yet while a source still searches: "Searching…" (so Escape can
// close it); "Nothing found" only once every source is done. A query holding a space (a trigger that allows them, `@`)
// says neither: without items the list closes, so the words typed after a trigger not picked from keep no list open. A pick inserts a mention chip, or a plain completion's text.
// A pick, Escape or a click outside closes the trigger and unmounts its sources (a running search is cancelled). Tab
// on an item that continues the query (`SourceItem.continueWith`: a folder), or a press on its row's arrow, goes on:
// the typed query becomes its text and the list stays open on it, no chip inserted; Enter, or a press on the row,
// inserts its chip, a folder's too. A mention left as text becomes its chip once a space is typed after it, and at a
// send while it is still the text at the trigger (`TriggerNamed`, read by the composer): when exactly one mention item
// reported while the trigger was typed is named by it (`named-mention.ts`: its label, `@Leo`, its `typed` text,
// `@../notes/`, or a folder's either without the slash), and, at a space, no item goes on past it (`@Anna` stays text
// while "Anna Smith" is reported).

import {
	Composer,
	type ComposerSuggestionMatch,
	type ComposerSuggestionsChangeReason,
	type ComposerSuggestionTrigger,
} from "@earendil-works/elanor-react";
import type { JsonValue, TableItem } from "@earendil-works/p4/v1";
import type { MentionScope, MentionTypeName, MentionWhere } from "@earendil-works/p4/v1/mentions";
import {
	ChevronRightIcon,
	useMessages,
	useMessageText,
	useNarrowViewport,
	useRegistry,
} from "@earendil-works/p4/v1/web";
import { byRank, type Found, type MentionTypeEntry, MentionTypes } from "@earendil-works/p4/v1/web/mentions";
import {
	type ComponentType,
	memo,
	type RefObject,
	useCallback,
	useEffect,
	useLayoutEffect,
	useMemo,
	useReducer,
	useState,
} from "react";
import type { Scopes } from "./chip-scopes.ts";
import type { MessageChip } from "./chips.tsx";
import styles from "./composer.module.css";
import { type ComposerPart, ComposerParts, type TextItem, type TextSourceProps } from "./contract.web.ts";
import { messages } from "./messages.ts";
import { namedAtSpace, namedBy, noneSeen, type Seen, seenWith, type TriggerText } from "./named-mention.ts";
import { useTouch } from "./touch.ts";

/** A suggestions entry of `ComposerParts`. */
type SuggestionPart = Extract<ComposerPart, { readonly slot: "suggestions" }>;

/** How many items a group shows: on a desktop, on a phone. */
const PER_GROUP = { desktop: 5, phone: 3 } as const;

/** How many items a group answering a path's step shows (`Found.step`: a folder's entries): on a desktop, a phone. */
const PER_STEP = { desktop: 12, phone: 6 } as const;

/** The mention the text at the open trigger names, and where that text is: what a send makes a chip there. */
export type TriggerNamed = { readonly at: TriggerText; readonly chip: MessageChip };

/**
 * The composer's completions, where the composer writes, each mention source rendered once per place it looks in
 * (`scopes`, the composer's own first); renders inside a `Composer.Root`. `named` holds the mention the text at the
 * last trigger typed names, kept when the trigger's match ends (a press on Send takes the field's focus and closes the
 * list) and dropped at Escape, which leaves the words as they are; its reader checks they are still there.
 */
export function MessageSuggestions(props: {
	readonly where: MentionWhere;
	readonly scopes: Scopes;
	readonly named: RefObject<TriggerNamed | undefined>;
}) {
	const parts = useRegistry(ComposerParts);
	const entries = useMemo(() => suggestionParts(parts), [parts]);
	const match = Composer.useSuggestionMatch(entries.triggers);
	// Where the person closed the list (a pick, Escape, a click outside): that trigger stays closed, its sources gone.
	const [closed, setClosed] = useState<number | undefined>(undefined);
	const { named } = props;
	const onClosed = useCallback(
		(at: number, reason: ComposerSuggestionsChangeReason) => {
			if (reason === "escape-key") named.current = undefined;
			setClosed(at);
		},
		[named],
	);
	if (match === null && closed !== undefined) setClosed(undefined);
	const open = match !== null && match.range.start !== closed;
	return open ? (
		<Matching
			key={`${match.character}:${match.range.start}`}
			match={match}
			named={named}
			onClosed={onClosed}
			parts={entries.byCharacter.get(match.character) ?? NO_PARTS}
			scopes={props.scopes}
			where={props.where}
		/>
	) : null;
}

const NO_PARTS: readonly TableItem<SuggestionPart>[] = [];

/** The suggestions entries: one trigger per character (the first entry's), and each character's entries. */
type SuggestionParts = {
	readonly triggers: readonly ComposerSuggestionTrigger[];
	readonly byCharacter: ReadonlyMap<string, readonly TableItem<SuggestionPart>[]>;
};

/** The suggestions entries of `parts` by trigger character, in plugin order (`composerParts` left out conflicts). */
function suggestionParts(parts: ReadonlyMap<string, TableItem<ComposerPart>> | undefined): SuggestionParts {
	const triggers: ComposerSuggestionTrigger[] = [];
	const byCharacter = new Map<string, TableItem<SuggestionPart>[]>();
	for (const item of parts?.values() ?? []) {
		const part = item.value;
		if (part.slot !== "suggestions") continue;
		const same = byCharacter.get(part.trigger.character);
		if (same !== undefined) same.push({ ...item, value: part });
		else {
			triggers.push(part.trigger);
			byCharacter.set(part.trigger.character, [{ ...item, value: part }]);
		}
	}
	return { triggers, byCharacter };
}

/** One group of the list: its key, heading, where it stands, and its sources. */
type Group = {
	readonly key: string;
	readonly title: string;
	/** People and agents 0, things here 1, the others 2 (then by plugin). */
	readonly rank: number;
	readonly plugin: string;
	readonly sources: readonly Source[];
};

/**
 * A source a group renders, by key: a mention type's in one place (`scope`, the composer's own if `base`), or a plain
 * completion's, in the composer's own place.
 */
type Source =
	| {
			readonly kind: "mention";
			readonly key: string;
			readonly entry: MentionTypeEntry;
			readonly scope: MentionScope;
			readonly base: boolean;
	  }
	| {
			readonly kind: "text";
			readonly key: string;
			readonly Source: ComponentType<TextSourceProps>;
			readonly scope: MentionScope;
	  };

/** An item of the list: a mention to insert as a chip, or a plain completion's text. */
type Item =
	| {
			readonly kind: "mention";
			readonly key: string;
			readonly type: MentionTypeName;
			readonly subject: JsonValue;
			readonly label: string;
			readonly hint?: string | undefined;
			readonly Icon: ComponentType;
			readonly score: number;
			/** The query a pick continues with instead of inserting the chip (`SourceItem.continueWith`). */
			readonly continueWith?: string | undefined;
			/** The text after the trigger that names it, where that is not its label (`SourceItem.typed`). */
			readonly typed?: string | undefined;
	  }
	| {
			readonly kind: "text";
			readonly key: string;
			readonly label: string;
			readonly hint?: string | undefined;
			readonly insert: string;
			readonly score: number;
	  };

/** What a source reported for a query, either kind's items made list items. */
type Reported = {
	readonly query: string;
	readonly items: readonly Item[];
	readonly done: boolean;
	/** One step of a path: its group shows more (`PER_STEP`). */
	readonly step?: boolean | undefined;
	/** Why the search failed, said instead of "Nothing found". */
	readonly error?: string | undefined;
};

/** How many items a group shows: a plain one, one answering a path's step. */
type Limits = { readonly group: number; readonly step: number };

/** The suggestions while `match` holds: its parts' groups, their sources rendered, the list from their reports. */
function Matching(props: {
	readonly match: ComposerSuggestionMatch;
	readonly parts: readonly TableItem<SuggestionPart>[];
	readonly where: MentionWhere;
	readonly scopes: Scopes;
	readonly named: RefObject<TriggerNamed | undefined>;
	readonly onClosed: (at: number, reason: ComposerSuggestionsChangeReason) => void;
}) {
	const text = useMessageText();
	const narrow = useNarrowViewport();
	const types = useRegistry(MentionTypes);
	const { match, parts, where, scopes, onClosed } = props;
	const groups = useMemo(() => groupsOf(parts, types, text, scopes), [parts, types, text, scopes]);
	const limits = narrow ? PHONE_LIMITS : DESKTOP_LIMITS;
	const list = useSuggestionList(match, groups, limits);
	const { insert } = Composer.useActions<MessageChip>();
	const { character, query } = match;
	const { start, end } = match.range;
	const spaced = namedAtSpace(list.seen, query);
	useEffect(() => {
		if (spaced === undefined) return;
		// The trigger, the text that names it and the space typed after them: the chip and the space, the caret after it.
		insert([chipOf(spaced), " "], { at: { start, end }, reason: "imperative-action" });
	}, [spaced, start, end, insert]);
	const atSend = query === "" || query.endsWith(" ") ? undefined : namedBy(list.seen, query);
	const { named } = props;
	// No cleanup: the match ends when the field loses its focus, also to a press on Send, which still sends it.
	useLayoutEffect(() => {
		named.current =
			atSend === undefined ? undefined : { at: { start, end, text: character + query }, chip: chipOf(atSend) };
	}, [named, atSend, start, end, character, query]);
	return (
		<>
			{list.sources.map((source) => (
				<RenderedSource
					key={source.key}
					source={source}
					query={match.query}
					where={where}
					report={list.reporterOf(source)}
				/>
			))}
			<SuggestionsPopup done={list.done} error={list.error} match={match} onClosed={onClosed} shown={list.shown} />
		</>
	);
}

const PHONE_LIMITS: Limits = { group: PER_GROUP.phone, step: PER_STEP.phone };
const DESKTOP_LIMITS: Limits = { group: PER_GROUP.desktop, step: PER_STEP.desktop };

/**
 * The list's state: each source's last report (by source key), the groups' order for a query, the list shown, and every
 * mention item reported while the trigger was typed (`seen`, late answers too).
 */
type ListState = {
	readonly reports: ReadonlyMap<string, Reported>;
	readonly order: ListOrder;
	readonly shown: ShownList | undefined;
	readonly seen: Seen<MentionItem>;
};

/** The order groups first showed in for `query`, by group key. */
type ListOrder = { readonly query: string; readonly keys: readonly string[] };

/** What the list shows: Elanor's results and the groups. */
type ShownList = ReturnType<typeof listOf>["shown"];

const EMPTY_LIST: ListState = {
	reports: new Map(),
	order: { query: "", keys: [] },
	shown: undefined,
	seen: noneSeen(),
};

/**
 * The list of `groups`' sources' reports for `match`, `limit` per group: their sources, a reporter per source (the same
 * function for the same source), the list shown (the last one answered: stale until every source reported for the
 * current query) and whether every source is done with it.
 */
function useSuggestionList(match: ComposerSuggestionMatch, groups: readonly Group[], limits: Limits) {
	const sources = useMemo(() => groups.flatMap((group) => group.sources), [groups]);
	// Declared here, it reads this render's query and sources (React runs a queued report with the latest reducer).
	const [state, dispatch] = useReducer(
		(before: ListState, { source, found }: { readonly source: Source; readonly found: Reported }): ListState => {
			// A late answer still says what exists: it names items too.
			const seen = seenWith(before.seen, found.items.filter(isMention));
			// Obsolete: a late answer for an older query, or a source retired since (a reload's new one replaced it).
			if (found.query !== match.query || !sources.includes(source))
				return seen === before.seen ? before : { ...before, seen };
			const reports = new Map(before.reports).set(source.key, found);
			if (!sources.every((each) => reports.get(each.key)?.query === match.query))
				return { ...before, reports, seen };
			return { reports, seen, ...listOf(match, groups, reports, before.order, limits) };
		},
		EMPTY_LIST,
	);
	const [reporters] = useState(() => new WeakMap<Source, (found: Reported) => void>());
	const reporterOf = useCallback(
		(source: Source) => {
			let reporter = reporters.get(source);
			if (reporter === undefined) {
				reporter = (found) => dispatch({ source, found });
				reporters.set(source, reporter);
			}
			return reporter;
		},
		[reporters],
	);
	const done = sources.every((source) => {
		const reported = state.reports.get(source.key);
		return reported?.query === match.query && reported.done;
	});
	// A failed search's why, said when nothing is found.
	const error = sources
		.map((source) => state.reports.get(source.key))
		.find((reported) => reported?.query === match.query && reported.error !== undefined)?.error;
	return { sources, reporterOf, seen: state.seen, shown: state.shown, done, error };
}

/** A mention item of the list. */
type MentionItem = Extract<Item, { readonly kind: "mention" }>;

/** Whether `item` is a mention (a plain completion's text names no chip). */
const isMention = (item: Item): item is MentionItem => item.kind === "mention";

/** A new chip of the mention `item`. */
function chipOf({ label, type, subject }: MentionItem): MessageChip {
	// The editor's id of the chip: a key within the draft, never sent nor a stored record's id.
	return { kind: "mention", id: crypto.randomUUID(), label, type, subject };
}

/** Whether a pick (`event`) goes on into the item instead of inserting it: Tab, or a press on the row's arrow. */
function goesOn(event: MouseEvent | KeyboardEvent): boolean {
	if (event instanceof KeyboardEvent) return event.key === "Tab";
	return event.target instanceof Element && event.target.closest("[data-suggestion-enter]") !== null;
}

/**
 * Elanor's list for `match`: `shown` (none yet: empty), "Searching…" until `done`, then "Nothing found", or why a
 * search failed (`error`); for a query holding a space, none of the three, and no list once it answered with nothing. A
 * memo: a source's report that changes nothing shown (one of several still answering) renders not the list or its rows.
 */
const SuggestionsPopup = memo(function SuggestionsPopup(props: {
	readonly match: ComposerSuggestionMatch;
	readonly shown: ShownList | undefined;
	readonly done: boolean;
	readonly error: string | undefined;
	readonly onClosed: (at: number, reason: ComposerSuggestionsChangeReason) => void;
}) {
	const { t } = useMessages(messages);
	const { insert } = Composer.useActions<MessageChip>();
	const { match, shown, done, error, onClosed } = props;
	const touch = useTouch();
	const goInto = t("goInto");
	// Words typed on after a trigger nobody picked from: no list unless something matches them. Elanor keeps an open list
	// open, so one answering this query with nothing is not rendered at all.
	const quiet = match.query.includes(" ");
	if (quiet && shown?.results.match.query === match.query && shown.results.items.length === 0) return null;
	let index = 0;
	return (
		<Composer.Suggestions
			match={match}
			onItemPick={(item: Item, picked, { event }) => {
				if (item.kind === "mention" && item.continueWith !== undefined && goesOn(event)) {
					// The query goes on, no chip: the text keeps the trigger's match, so the list stays open on it.
					insert(`${match.character}${item.continueWith}`, { at: picked.range, reason: "item-press", event });
				} else if (item.kind === "mention")
					insert(chipOf(item), { at: picked.range, reason: "item-press", event, space: true });
				else insert(item.insert, { at: picked.range, reason: "item-press", event, space: true });
			}}
			onOpenChange={(open, details) => {
				if (!open && details.reason !== "input-change" && details.reason !== "focus-out")
					onClosed(match.range.start, details.reason);
			}}
			results={shown?.results}
		>
			<Composer.SuggestionStatus />
			<Composer.SuggestionPortal>
				<Composer.SuggestionPositioner>
					<Composer.SuggestionPopup data-suggestions="">
						<Composer.SuggestionList aria-label={t("suggestions")}>
							{(shown?.lists ?? []).map((group) => (
								<Composer.SuggestionGroup data-suggestion-group={group.key} key={group.key}>
									<Composer.SuggestionGroupLabel>{group.title}</Composer.SuggestionGroupLabel>
									{group.items.map((item) => (
										<SuggestionRow goInto={goInto} index={index++} item={item} key={item.key} touch={touch} />
									))}
								</Composer.SuggestionGroup>
							))}
						</Composer.SuggestionList>
						{quiet ? null : (
							<Composer.SuggestionEmpty>
								{done ? (error ?? t("nothingFound")) : t("searching")}
							</Composer.SuggestionEmpty>
						)}
					</Composer.SuggestionPopup>
				</Composer.SuggestionPositioner>
			</Composer.SuggestionPortal>
		</Composer.Suggestions>
	);
});

/** A group as the list shows it: its heading and items. */
type ShownGroup = { readonly key: string; readonly title: string; readonly items: readonly Item[] };

/**
 * The list for `match` from `reports`: each group's items reported for its query, by rank, `limit` per group, and the
 * groups' order after it. The groups keep the order they first showed in for this query (`before`); a group with items
 * for the first time joins below them.
 */
function listOf(
	match: ComposerSuggestionMatch,
	groups: readonly Group[],
	reports: ReadonlyMap<string, Reported>,
	before: ListOrder,
	limits: Limits,
) {
	const keys = before.query === match.query ? [...before.keys] : [];
	const lists = new Map<string, ShownGroup>();
	for (const group of groups) {
		const answered = group.sources.flatMap((source) => {
			const reported = reports.get(source.key);
			return reported?.query === match.query ? [reported] : [];
		});
		const limit = answered.some(({ step }) => step === true) ? limits.step : limits.group;
		const items = onceEach(answered.flatMap((reported) => reported.items).sort(byRank)).slice(0, limit);
		if (items.length === 0) continue;
		lists.set(group.key, { key: group.key, title: group.title, items });
		if (!keys.includes(group.key)) keys.push(group.key);
	}
	const shown = keys.flatMap((key) => {
		const list = lists.get(key);
		return list === undefined ? [] : [list];
	});
	return {
		order: { query: match.query, keys },
		shown: { results: { match, items: shown.flatMap((group) => group.items) }, lists: shown },
	};
}

/** `items` with an item two places found kept once, the first (the best ranked: `items` come sorted). */
function onceEach(items: readonly Item[]): Item[] {
	const seen = new Set<string>();
	const once: Item[] = [];
	for (const item of items) {
		if (seen.has(item.key)) continue;
		seen.add(item.key);
		once.push(item);
	}
	return once;
}

/**
 * The groups of `parts`: for a mentions entry, people and agents, things here (every opted-in kind's source in one
 * group) and each other type with a source its own, each mention source once per place in `scopes`; for a plain
 * entry, its own, in the composer's own place (the first of `scopes`). In the fixed order: people, things,
 * then the others by plugin.
 */
function groupsOf(
	parts: readonly TableItem<SuggestionPart>[],
	types: ReadonlyMap<string, TableItem<MentionTypeEntry>> | undefined,
	text: (message: MentionTypeEntry["page"]["title"]) => string,
	scopes: Scopes,
): readonly Group[] {
	const groups = new Map<string, { key: string; title: string; rank: number; plugin: string; sources: Source[] }>();
	const add = (key: string, rank: number, title: string, plugin: string, source: Source) => {
		const group = groups.get(key) ?? { key, title, rank, plugin, sources: [] };
		if (!group.sources.some((each) => each.key === source.key)) group.sources.push(source);
		groups.set(key, group);
	};
	for (const { value: part, plugin } of parts) {
		const completes = part.completes;
		if (completes.kind === "text") {
			add(part.part, 2, text(completes.title), plugin, {
				kind: "text",
				key: part.part,
				Source: completes.source,
				scope: scopes[0],
			});
			continue;
		}
		for (const { value: entry, plugin: owner } of types?.values() ?? []) {
			if (entry.page.source === undefined) continue;
			if (completes.types !== "all" && !completes.types.includes(entry.type.name)) continue;
			const title = text(entry.page.title);
			for (const [at, scope] of scopes.entries()) {
				const key = `${entry.type.name} ${scopeKey(scope)}`;
				const source: Source = { kind: "mention", key, entry, scope, base: at === 0 };
				if (entry.group === "people") add("people", 0, title, owner, source);
				else if (entry.group === "things") add("things", 1, title, owner, source);
				else add(entry.type.name, 2, title, owner, source);
			}
		}
	}
	return [...groups.values()].sort(
		(a, b) => a.rank - b.rank || (a.plugin < b.plugin ? -1 : a.plugin > b.plugin ? 1 : 0),
	);
}

/** A place's part of a source's key: its workspace and location, as the composer tells places apart. */
function scopeKey({ workspace, location }: MentionScope): string {
	// No id holds a space.
	const at = location === undefined ? "own" : location === null ? "home" : `${location.machine} ${location.folder}`;
	return `${workspace} ${at}`;
}

/** One source rendered while its trigger is typed: a mention type's `Source`, or a plain completion's. */
const RenderedSource = memo(function RenderedSource(props: {
	readonly source: Source;
	readonly query: string;
	readonly where: MentionWhere;
	readonly report: (found: Reported) => void;
}) {
	const { source, query, where, report } = props;
	if (source.kind === "text")
		return <TextSource Source={source.Source} query={query} report={report} scope={source.scope} where={where} />;
	return (
		<MentionSource
			base={source.base}
			entry={source.entry}
			query={query}
			report={report}
			scope={source.scope}
			where={where}
		/>
	);
});

/** A mention type's source, its reports made list items of its type. */
function MentionSource(props: {
	readonly entry: MentionTypeEntry;
	readonly query: string;
	readonly where: MentionWhere;
	readonly scope: MentionScope;
	readonly base: boolean;
	readonly report: (found: Reported) => void;
}) {
	const { entry, query, where, scope, base, report } = props;
	const Source = entry.page.source!;
	const mapped = useCallback(
		(found: Found<JsonValue>) =>
			report({
				query: found.query,
				done: found.done,
				step: found.step,
				error: found.error,
				items: found.items.map((item) => ({
					kind: "mention",
					key: `${entry.type.name}:${item.key}`,
					type: entry.type.name,
					subject: item.subject,
					label: item.label,
					hint: item.hint,
					Icon: item.icon ?? entry.page.icon,
					score: item.score,
					continueWith: item.continueWith,
					typed: item.typed,
				})),
			}),
		[entry, report],
	);
	return <Source base={base} purpose="insert" query={query} report={mapped} scope={scope} where={where} />;
}

/** A plain completion's source, its reports made list items. */
function TextSource(props: {
	readonly Source: ComponentType<TextSourceProps>;
	readonly query: string;
	readonly where: MentionWhere;
	readonly scope: MentionScope;
	readonly report: (found: Reported) => void;
}) {
	const { Source, query, where, scope, report } = props;
	const mapped = useCallback(
		(found: { query: string; items: readonly TextItem[]; done: boolean }) =>
			report({
				query: found.query,
				done: found.done,
				items: found.items.map((item) => ({ kind: "text", ...item })),
			}),
		[report],
	);
	return <Source query={query} report={mapped} scope={scope} where={where} />;
}

/**
 * One row of the list: an item's icon, label and hint; an item that goes on (a folder) ends in an arrow, which a press
 * goes into (as Tab does), its key shown beside it while the row is highlighted, but on a touch screen.
 */
function SuggestionRow(props: {
	readonly item: Item;
	readonly index: number;
	readonly touch: boolean;
	readonly goInto: string;
}) {
	const { item, index, touch, goInto } = props;
	return (
		<Composer.SuggestionItem className={styles.suggestion} data-suggestion={item.label} index={index}>
			{item.kind === "mention" ? <item.Icon /> : null}
			<span className={styles.suggestionLabel}>{item.label}</span>
			{item.hint === undefined ? null : <span className={styles.suggestionHint}>{item.hint}</span>}
			{item.kind === "mention" && item.continueWith !== undefined ? (
				<span className={styles.suggestionEnter} data-suggestion-enter="" title={goInto}>
					{touch ? null : <kbd className={styles.suggestionKey}>⇥</kbd>}
					<ChevronRightIcon />
				</span>
			) : null}
		</Composer.SuggestionItem>
	);
}
