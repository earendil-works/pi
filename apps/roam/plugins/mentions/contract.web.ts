// The mentions plugin's web contract (`@earendil-works/pi-roam/v1/web/mentions`): how the page finds, shows, opens mentions.
// A `Source` is a component rendered while a query is typed: it reports what it found per query, never returns it; the
// list of their reports as the composer's `@` and the command menu's Go to show it (`useReportedList`).

import {
	arr,
	bool,
	type Ctx,
	collect,
	type FacetSelf,
	type JsonValue,
	lit,
	type MessageData,
	map,
	nul,
	num,
	obj,
	type PiRoamPrincipal,
	recursive,
	type Static,
	str,
	type TableItem,
	union,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import type { SentMention } from "@earendil-works/pi-roam/v1/harness";
import type { Destination, Target } from "@earendil-works/pi-roam/v1/web";
import type { SessionSide } from "@earendil-works/pi-roam/v1/web/transcript";
import type { ComponentType, ReactElement, ReactNode } from "react";
import { LABEL_MAX, type MentionScope, type MentionType, MentionTypeName, type MentionWhere } from "./contract.ts";
import { mentionsPlugin } from "./plugin.ts";

export {
	carriesMentions,
	copyMentionParts,
	type DraggedMentions,
	dragMentions,
	droppedMentions,
	type MentionParts,
	pastedMentionParts,
} from "./mention-drag.ts";
export { useMentionSearch } from "./mention-search.ts";
export {
	groupOrder,
	groupRank,
	type ListGroup,
	type ListItem,
	type ListLimits,
	type ListReport,
	type ListSource,
	type ReportedList,
	type ShownGroup,
	type ShownList,
	useReportedList,
} from "./reported-list.ts";
export { type ThingMentionPage, thingMention } from "./things-web.ts";

/** A type's page side: how `@` and cmd+K find it, how a mention of it looks, where a click on one goes. */
export type MentionTypePage<R extends JsonValue> = {
	/** Its group's heading in the suggestions ("Files"). */
	readonly title: MessageData;
	readonly icon: ComponentType;
	/** What matches a query, rendered while one is typed; none: never suggested (a type only code inserts). */
	readonly source?: ComponentType<SourceProps<R>>;
	/**
	 * How a mention of it shows; none: the generic chip (its icon and label, its title as the tooltip). A sent chip that
	 * opens is named by what this chip reads aloud, then what it is (`describe`): it reads its visible words first.
	 */
	readonly chip?: ComponentType<ChipProps<R>>;
	/**
	 * What a chip of it shows in an answer's text where `chip` needs no more than an icon and words: the transcript then
	 * draws it itself, with half the elements, as an hour's answers hold hundreds. In a person's message and in a card it is
	 * always `chip`. A hook, called for each chip; `undefined` for a subject `chip` draws better. None: `chip` draws them all.
	 */
	readonly useSentChip?: (props: Omit<ChipProps<R>, "place" | "WithTooltip">) => SentChip | undefined;
	/**
	 * Where a click on a sent mention of `subject` (labelled `label`) goes; `where` is the chip's. None, or `undefined`
	 * for a subject: the chip opens nothing.
	 */
	readonly open?: (subject: R, label: string, where: MentionWhere) => OpenAt | undefined;
	/**
	 * A quick look at a sent mention, which a press on its chip shows instead of going where `open` says (a picture's
	 * file full screen); none: the chip opens as `open` says.
	 */
	readonly look?: MentionLook<R>;
	/** What a screen reader says a chip of `subject` is ("person"); none: the title. */
	readonly describe?: (subject: R) => MessageData;
	/**
	 * The text a sent chip of `subject` (labelled `label`) dragged out carries for targets other than this origin's page
	 * (a field, a terminal, another app): a file's full path. None: the address a click on it opens, else `@<label>`.
	 * A copy of a sent chip gives it too; none: `@<label>`.
	 */
	readonly dragText?: (subject: R, label: string) => string;
	/**
	 * The file a mention of `subject` (labelled `label`) dragged out of the page is, read in workspace `from` (where the
	 * drag started), for a host that puts files where a drag is dropped (the apps: a file in Finder). None, or
	 * `undefined` for a subject (a folder): it carries only its text.
	 */
	readonly dragFile?: (subject: R, label: string, from: WorkspaceId) => DragFile | undefined;
	/**
	 * The place a chip of `subject` (labelled `label`) adds to where the composer's sources look (a workspace, a
	 * folder); `where` is the composer's own. None, or `undefined` for a subject: the chip adds none.
	 */
	readonly scope?: (subject: R, label: string, where: MentionWhere) => MentionScope | undefined;
	/**
	 * How the paths the agent writes in answers (a code span) and a call acts on are read as mentions of it: rendered
	 * once per shown conversation, it reports a `PathReading` (again whenever what it reads with changes; `undefined`
	 * while it can't place paths). None: the type takes no path. The first type in plugin order with one reads every
	 * path.
	 */
	readonly pathReader?: ComponentType<PathReaderProps<R>>;
};

/**
 * A type's quick look (`MentionTypePage.look`): whether a mention of `subject` labelled `label` has one (a file's when
 * it is a picture), and the component drawing it, mounted beside the transcript's rows while it shows.
 */
export type MentionLook<R extends JsonValue> = {
	readonly shows: (subject: R, label: string) => boolean;
	readonly component: ComponentType<LookProps<R>>;
};

/**
 * What a quick look is drawn with: the mention, where its chip is, the chip it grows from (`origin`), where the chip
 * opens it otherwise (`open`, `undefined` where it opens nothing here: the look's Open in tab), and `ended`, called once
 * it closed (`closed`) or could not show (`failed`: the chip then opens as `open` says, where the reason shows).
 */
export type LookProps<R extends JsonValue> = {
	readonly subject: R;
	readonly label: string;
	readonly where: MentionWhere;
	readonly origin: Element | null;
	readonly open: (() => void) | undefined;
	readonly ended: (how: "closed" | "failed") => void;
};

/**
 * A file a mention dragged out of the page is (`MentionTypePage.dragFile`): the name it is written as, and its
 * single-use download address, made when the host asks for it, with `ctx` (the asker's: live while it asks).
 */
export type DragFile = {
	readonly name: string;
	readonly url: (ctx: Ctx<PiRoamPrincipal>) => Promise<string>;
};

/** What a type's `PathReader` is rendered with: where the conversation shows, and where it reports its reading. */
export type PathReaderProps<R extends JsonValue> = {
	readonly where: MentionWhere;
	/** Takes the reader's reading, or `undefined` while it can't place paths; keeps its identity per reader. */
	readonly report: (reading: PathReading<R> | undefined) => void;
};

/**
 * How a type reads the paths an answer wrote (as written, without a `file://` scheme or a line after it, `:12`, `#L12`:
 * full, from the home folder `~/…`, or relative to where the conversation works). `place`: where a path would be, from
 * its form alone, asking nothing (a chip draws from it; `undefined`: it can't be one of this type's). `check`: what it
 * names now, asked when its chip is pressed: the path itself, else in a folder its answer names near it, else what a
 * search below where it was placed finds ending in it (a bare `install.md` for `docs/install.md`).
 */
export type PathReading<R extends JsonValue> = {
	readonly place: (path: string) => PathSubject<R> | undefined;
	readonly check: PathRead<R>;
};

/**
 * What path `path` names now (`PathCheck`); it rejects when it can't be asked now (asked again at the next press).
 * `folders` (none: a call's path): the folders the answer writing it names near it, nearest first (as written: full, `~/…` or relative): a
 * relative path naming nothing where it was placed is tried in each before it is searched for (the agent named a folder
 * once, then its files by name alone).
 */
export type PathRead<R extends JsonValue> = (path: string, folders?: readonly string[]) => Promise<PathCheck<R>>;

/**
 * What a press found a path names: one subject (`found`: the path itself, as the reader found it, or the one entry a
 * search found ending in it), several entries ending in it to choose from (`several`, each `shown` as its path below
 * where the search looked), or none (`none`: `searched`, where the search looked, `undefined` where nothing was
 * searched); `partial`: the search was cut short (a very large folder), so it may have missed some.
 */
export type PathCheck<R extends JsonValue> =
	| ({ readonly kind: "found" } & PathSubject<R>)
	| {
			readonly kind: "several";
			readonly found: readonly (PathSubject<R> & { readonly shown: string })[];
			readonly partial: boolean;
	  }
	| { readonly kind: "none"; readonly searched: string | undefined; readonly partial: boolean };

/**
 * What a path names, as its reader found it: the mention's subject, and how its chip is labelled from the words that
 * wrote it (the words themselves, or as the type labels such a mention: a folder's with a slash at its end, which says
 * where a click on it goes).
 */
export type PathSubject<R extends JsonValue> = { readonly subject: R; readonly label: (written: string) => string };

/**
 * What a source is rendered with: the query, where the composer is, the place it looks in (`scope`: the list renders a
 * source once per place, the composer's own first, `base`, then each its chips add), for whom, and where it reports.
 */
export type SourceProps<R extends JsonValue> = {
	readonly query: string;
	readonly where: MentionWhere;
	/** The place this rendering looks in: the composer's own (`base`), or one a chip added. */
	readonly scope: MentionScope;
	/** Whether `scope` is the composer's own place: a source looking only there reports nothing elsewhere. */
	readonly base: boolean;
	/** The composer inserts what is picked (`insert`); cmd+K opens it (`open`), and a source may look wider for it. */
	readonly purpose: "insert" | "open";
	/** Called per query; a later report for the same query replaces the earlier. Keeps its identity per source. */
	readonly report: (found: Found<R>) => void;
};

/**
 * What a source found for `query`: its items (20 at most), whether more may still come (`done: false`), whether they
 * are one step of a path (`step`: a folder's entries, as a shell lists them; its group shows more of them), and, when
 * the search failed, what the list says instead of "Nothing found" (`error`). No items and `done: false` says nothing
 * found yet (a search on its way): the list keeps what the source found before, shown and never picked, until its next
 * report with items or `done`.
 */
export type Found<R extends JsonValue> = {
	readonly query: string;
	readonly items: readonly SourceItem<R>[];
	readonly done: boolean;
	readonly step?: boolean;
	readonly error?: string;
};

/** One thing a source found. */
export type SourceItem<R extends JsonValue> = {
	/** What it names, unique within the type: the list shows an item two places found once, by its key. */
	readonly key: string;
	readonly subject: R;
	/** The chip's words, sent as `@<label>`. */
	readonly label: string;
	/** Beside it in the list: a path, a machine, a kind. */
	readonly hint?: string;
	/** Its icon in the list, else its type's. */
	readonly icon?: ComponentType;
	/** `rankLabel`'s, or a server's on the same scale: the list orders a group by it, then by label. */
	readonly score: number;
	/**
	 * What a pick does instead of inserting a chip: the typed query becomes this text (after the trigger) and the list
	 * stays open on it, as a shell completes a folder's path and goes on inside it (a folder descended into).
	 */
	readonly continueWith?: string;
	/**
	 * The text after the trigger that names it, where that is not its label (a path typed `../notes/`, said by its full
	 * path): a space typed after that text, or after its label, makes it its chip.
	 */
	readonly typed?: string;
};

/**
 * What a chip is drawn with: the mention's subject and label, where it shows, its outcome (a sent one's, or
 * `unavailable` while composing one the agent can't read), and `WithTooltip`, the list's one tooltip: a chip with a
 * tooltip renders its root through it (`<WithTooltip render={<Mention />} tooltip="Leo · person">@Leo</WithTooltip>`),
 * so a long transcript mounts no tooltip per chip. In the composer nothing may wrap the root: Elanor's chip place
 * bounds a chip right in it, and a wrapped `Mention` keeps its own 75% bound and cuts its label (`@pi` as `@.`).
 */
export type ChipProps<R extends JsonValue> = {
	readonly subject: R;
	readonly label: string;
	readonly where: MentionWhere;
	readonly place: "composer" | "transcript";
	readonly outcome?: MentionOutcome | undefined;
	readonly WithTooltip: ComponentType<ChipTooltipProps>;
};

/** A chip in an answer as the transcript draws it (`MentionTypePage.useSentChip`): its icon, its words, its tooltip. */
export type SentChip = {
	readonly icon: ComponentType;
	readonly label: string;
	readonly tooltip: string;
};

/**
 * What `ChipProps.WithTooltip` takes: the element it renders as the tooltip's trigger, the tooltip's text, children.
 *
 */
export type ChipTooltipProps = {
	readonly render: ReactElement;
	readonly tooltip: string;
	readonly children?: ReactNode;
};

/** How a mention's expansion went (`SentMention.outcome`). */
export type MentionOutcome = SentMention["outcome"];

/**
 * A mention's subject as a chip holds it: a JSON value, whichever type's (its type's own schema checks it when it is
 * sent), so a draft holding chips is data its slot can store.
 */
const ChipSubject = recursive<JsonValue>(mentionsPlugin.id("json"), (self) =>
	union([str(), num(), bool(), nul(), arr(self), map(self)]),
);

/**
 * A mention as the composer holds it (an Elanor chip: `id` is the editor's, one per chip), every type alike: people,
 * things, files. Stored in drafts.
 */
export const MentionChip = obj({
	kind: lit("mention"),
	id: str(),
	label: str({ min: 1, max: LABEL_MAX }),
	type: MentionTypeName,
	subject: ChipSubject,
});

/** A mention as the composer holds it (see `MentionChip`). */
export type MentionChip = Static<typeof MentionChip>;

/**
 * Where a click on a mention goes: a target, going to `to` (left out: as a link to it goes; the chip is a link,
 * `useLinks().href`); or an entry of the session's area, opened by `show` with the area's `useSessionSide()`
 * (`side.open(entry, value)`: the entry's typed token and its value; where a session shows without an area, the chip
 * opens nothing).
 */
export type OpenAt =
	| { readonly kind: "target"; readonly target: Target; readonly to?: Destination }
	| { readonly kind: "side"; readonly show: (side: SessionSide) => void };

/**
 * A type's group in the suggestions: people and agents first, then things here (every kind opted in with
 * `thingMention`, one group), then the others, each its own, in plugin order.
 */
export type MentionGroup = "people" | "things" | "own";

/** One type's page side, as `MentionTypes` keeps it (its subject's type erased). */
export type MentionTypeEntry = {
	readonly type: MentionType<JsonValue>;
	readonly page: MentionTypePage<JsonValue>;
	readonly group: MentionGroup;
};

/** Every type's page side, by type name (the first by plugin name wins a name; a second is reported). */
export const MentionTypes = mentionsPlugin.registry<
	readonly MentionTypeEntry[],
	ReadonlyMap<string, TableItem<MentionTypeEntry>>
>("types", { version: 1 });

/** Gives mention type `type` its page side: a group of its own in the suggestions. */
export function mentionType<R extends JsonValue>(
	self: FacetSelf,
	type: MentionType<R>,
	page: MentionTypePage<R>,
): void {
	// The registry keeps every type erased: a subject reaches `page`'s parts only after `type.subject` checked it.
	collect(self, MentionTypes, [{ type, page, group: "own" } as unknown as MentionTypeEntry]);
}
