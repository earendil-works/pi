// The composer's completions (target §18, "Completions"): every `suggestions` entry of `ComposerParts`.
// One `useSuggestionMatch` over every contributed trigger: Elanor allows one list per root.
//
// The list is the mentions plugin's (`useReportedList`, which the command menu's Go to shares): a report for another
// query than the current one (a late answer) or from a source no longer rendered (one from before a reload) is
// dropped. The list answers the current query once every source has reported for it, and keeps the last list until
// then. Until an item is found for the current query the last list stays as it is while a source still searches, and
// from then on what a source still searching found before stays (stale) until it answers: typing on never shrinks the
// list to the sources that answer at once, nor to "Searching…". Only an item its source found for the current query
// is picked. A list answering an earlier query is Elanor's stale list: it refuses every pick, and Enter waits a second
// for the answer, then picks its first item. In a list answering the current query a stale item is a disabled row.
// Either keeps its look until its answer is late (`composer.module.css`): a search answering between two keys greys
// nothing. A group that arrives late joins below the groups that answered, so it never moves what Enter picks.
// "Searching…" shows while a source still searches and there is no last list to keep, so Escape can close it. A query
// holding a space says neither it nor "Nothing found": while nothing is found for it the list closes, so words typed
// after a trigger not picked from keep no list open.
//
// A mention left as text becomes its chip at a space after it or at a send only when exactly one reported mention item
// is named by it, and, at a space, no item goes on past it (`@Anna` stays text while "Anna Smith" is reported).

import {
	Composer,
	type ComposerSuggestionMatch,
	type ComposerSuggestionsChangeReason,
	type ComposerSuggestionTrigger,
} from "@earendil-works/elanor-react";
import type { JsonValue, TableItem } from "@earendil-works/pi-roam/v1";
import type { MentionScope, MentionTypeName, MentionWhere } from "@earendil-works/pi-roam/v1/mentions";
import {
	ChevronRightIcon,
	useMessages,
	useMessageText,
	useNarrowViewport,
	useRegistry,
} from "@earendil-works/pi-roam/v1/web";
import {
	type Found,
	groupOrder,
	groupRank,
	type ListLimits,
	type ListReport,
	type MentionTypeEntry,
	MentionTypes,
	type ShownGroup,
	useReportedList,
} from "@earendil-works/pi-roam/v1/web/mentions";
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
import { type ComposerPart, ComposerParts, type TextSourceProps } from "./contract.web.ts";
import { useListRoom } from "./list-room.ts";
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
 * A source a group renders, by key, and the component rendered for it: a mention type's in one place (`scope`, the
 * composer's own if `base`), or a plain completion's, in the composer's own place.
 */
type Source =
	| {
			readonly kind: "mention";
			readonly key: string;
			readonly component: NonNullable<MentionTypeEntry["page"]["source"]>;
			readonly entry: MentionTypeEntry;
			readonly scope: MentionScope;
			readonly base: boolean;
	  }
	| {
			readonly kind: "text";
			readonly key: string;
			readonly component: ComponentType<TextSourceProps>;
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

/** What a source reported for a query, either kind's items made list items (`step`: a path's, its group longer). */
type Reported = ListReport<Item>;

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
	// Every mention item reported while the trigger was typed, late answers too: a late answer still names what exists.
	const [seen, see] = useReducer(
		(before: Seen<MentionItem>, report: ListReport<Item>) => seenWith(before, report.items.filter(isMention)),
		undefined,
		noneSeen<MentionItem>,
	);
	const list = useReportedList(match, groups, limits, see);
	const shown = useMemo<ShownList | undefined>(
		() =>
			list.shown === undefined
				? undefined
				: {
						results: { match: list.shown.asked, items: list.shown.groups.flatMap((group) => group.items) },
						lists: list.shown.groups,
						stale: new Set(list.shown.groups.flatMap((group) => group.items.slice(group.found))),
					},
		[list.shown],
	);
	const { insert } = Composer.useActions<MessageChip>();
	const { character, query } = match;
	const { start, end } = match.range;
	const spaced = namedAtSpace(seen, query);
	useEffect(() => {
		if (spaced === undefined) return;
		// The trigger, the text that names it and the space typed after them: the chip and the space, the caret after it.
		insert([chipOf(spaced), " "], { at: { start, end }, reason: "imperative-action" });
	}, [spaced, start, end, insert]);
	const atSend = query === "" || query.endsWith(" ") ? undefined : namedBy(seen, query);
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
			<SuggestionsPopup
				done={list.done}
				empty={list.empty}
				error={list.error}
				match={match}
				onClosed={onClosed}
				shown={shown}
			/>
		</>
	);
}

const PHONE_LIMITS: ListLimits = { group: PER_GROUP.phone, step: PER_STEP.phone };
const DESKTOP_LIMITS: ListLimits = { group: PER_GROUP.desktop, step: PER_STEP.desktop };

/** What the list shows: Elanor's results (the match the list answered, its items), the groups, the stale items. */
type ShownList = {
	readonly results: { readonly match: ComposerSuggestionMatch; readonly items: readonly Item[] };
	readonly lists: readonly ShownGroup<Item, string>[];
	/** The stale items (each group's after its `found` first, `useReportedList`): shown, never picked. */
	readonly stale: ReadonlySet<Item>;
};

const NONE_STALE: ReadonlySet<Item> = new Set();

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
 * Above or below the trigger's line, never beside it. An Elanor gap: its positioner keeps Base UI's popover fallback
 * (`fallbackAxisSide: 'end'`): where neither above nor below fits, it opens beside the trigger, over the line being
 * typed; Base UI's dropdown default is `'none'`.
 */
const ABOVE_OR_BELOW = { fallbackAxisSide: "none" } as const;

/**
 * Elanor's list for `match`: `shown` (none yet: empty), its stale items never picked, "Searching…" until `done`, then
 * "Nothing found", or why a search failed (`error`); for a query holding a space, none of the three, and no list while
 * nothing is found for it (`empty`). A memo: a source's report that changes nothing shown (one of several still
 * answering) renders not the list or its rows.
 */
const SuggestionsPopup = memo(function SuggestionsPopup(props: {
	readonly match: ComposerSuggestionMatch;
	readonly shown: ShownList | undefined;
	readonly done: boolean;
	readonly empty: boolean;
	readonly error: string | undefined;
	readonly onClosed: (at: number, reason: ComposerSuggestionsChangeReason) => void;
}) {
	const { t } = useMessages(messages);
	const { insert } = Composer.useActions<MessageChip>();
	const { match, shown, done, empty, error, onClosed } = props;
	const touch = useTouch();
	const room = useListRoom(touch);
	const goInto = t("goInto");
	// Words typed on after a trigger nobody picked from: no list unless something matches them. Elanor keeps an open
	// list open, so with nothing found for this query none is rendered at all, nor the last list kept in its place.
	const quiet = match.query.includes(" ");
	if (quiet && empty) return null;
	// The stale items of a list answering this query are disabled rows. A list answering another query is stale to
	// Elanor, which refuses every pick itself and, for an Enter pressed meanwhile, picks the answer's first item as it
	// arrives: no row is disabled then, as Elanor learns which indexes are disabled a render after they change and
	// would pass over the answer's first rows for those disabled before.
	const disabled = shown?.results.match.query === match.query ? shown.stale : NONE_STALE;
	let index = 0;
	return (
		<Composer.Suggestions
			match={match}
			onItemPick={(item: Item, picked, { event }) => {
				// For the same reason a row disabled in this render may still be picked: never a stale item.
				if (disabled.has(item)) return;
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
				<Composer.SuggestionPositioner collisionAvoidance={ABOVE_OR_BELOW} collisionPadding={room}>
					<Composer.SuggestionPopup className={styles.suggestions} data-suggestions="">
						<Composer.SuggestionList aria-label={t("suggestions")}>
							{(shown?.lists ?? []).map((group) => (
								<Composer.SuggestionGroup data-suggestion-group={group.key} key={group.key}>
									<Composer.SuggestionGroupLabel>{group.title}</Composer.SuggestionGroupLabel>
									{group.items.map((item) => (
										<SuggestionRow
											disabled={disabled.has(item)}
											goInto={goInto}
											index={index++}
											item={item}
											key={item.key}
											touch={touch}
										/>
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
			add(part.part, groupRank("own"), text(completes.title), plugin, {
				kind: "text",
				key: part.part,
				component: completes.source,
				scope: scopes[0],
			});
			continue;
		}
		for (const { value: entry, plugin: owner } of types?.values() ?? []) {
			const component = entry.page.source;
			if (component === undefined) continue;
			if (completes.types !== "all" && !completes.types.includes(entry.type.name)) continue;
			const title = text(entry.page.title);
			for (const [at, scope] of scopes.entries()) {
				const key = `${entry.type.name} ${scopeKey(scope)}`;
				const source: Source = { kind: "mention", key, component, entry, scope, base: at === 0 };
				if (entry.group === "people") add("people", groupRank("people"), title, owner, source);
				else if (entry.group === "things") add("things", groupRank("things"), title, owner, source);
				else add(entry.type.name, groupRank("own"), title, owner, source);
			}
		}
	}
	return [...groups.values()].sort(groupOrder);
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
		return <TextSource Source={source.component} query={query} report={report} scope={source.scope} where={where} />;
	return (
		<MentionSource
			Source={source.component}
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
	readonly Source: NonNullable<MentionTypeEntry["page"]["source"]>;
	readonly entry: MentionTypeEntry;
	readonly query: string;
	readonly where: MentionWhere;
	readonly scope: MentionScope;
	readonly base: boolean;
	readonly report: (found: Reported) => void;
}) {
	const { Source, entry, query, where, scope, base, report } = props;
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
		(found: Parameters<TextSourceProps["report"]>[0]) =>
			report({
				query: found.query,
				done: found.done,
				error: found.error,
				items: found.items.map((item) => ({ kind: "text", ...item })),
			}),
		[report],
	);
	return <Source query={query} report={mapped} scope={scope} where={where} />;
}

/**
 * One row of the list: an item's icon, label and hint; an item that goes on (a folder) ends in an arrow, which a press
 * goes into (as Tab does), its key shown beside it while the row is highlighted, but on a touch screen. A `disabled`
 * one (a stale item) is shown and never picked.
 */
function SuggestionRow(props: {
	readonly item: Item;
	readonly index: number;
	readonly disabled: boolean;
	readonly touch: boolean;
	readonly goInto: string;
}) {
	const { item, index, disabled, touch, goInto } = props;
	return (
		<Composer.SuggestionItem
			className={styles.suggestion}
			data-suggestion={item.label}
			disabled={disabled}
			index={index}
		>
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
