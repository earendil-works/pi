// A Selection's spec (target §14, "Selections"): what a screen asks the World for, as data. Whose eyes (`viewer`: a
// person, the server, or a group seen as a member who is in it alone; for the children lists the World builds itself
// also a session's agent), which rows (`rows`: kinds, the kinds implementing an interface, or every kind), where
// (`under` a workspace, `depth`: right in it, anywhere below but inside sessions' leaves, or everything), which of them
// (`where`, a small tagged expression over the row's facts, its summary's declared fields, the viewer's marks and time
// windows that age out), and in which order (`sort`, then `group`). Marks and summary fields are named; the World
// refuses a spec naming a mark nobody declares or a summary field a selected kind doesn't declare. The rows a view
// holds are the cached records themselves (`world-view.ts`); a page reads them through a list window.
//
// A plugin registers what a screen shows as a Selection by name (`defineSelection`, served with `serveSelections`),
// written with tokens and helpers (`kinds: [SessionWorkspace]`, `anyOf(touchedWithin(DAY), attention("working"))`) that
// build its spec's data: without the viewer (the caller) and the workspace (`under`, the one its list object names): a
// page or server code names a registered Selection, never sends a spec. A row carries the order as fields of its own
// (`SelectionRow`'s `g`, `m1`, `n1`, `s1`, `m2`, `n2`, `s2`, `t` and its `row`, `SelectionRowOrder`), so a list's kept
// end, which Chord keeps as those fields, is restored exactly after a restart.
//
// Import order: `/v1` is the entry (see `contract.ts`).

import {
	arr,
	bool,
	checkValue,
	EpochMs,
	GroupId,
	int,
	KindName,
	lit,
	num,
	obj,
	oneOf,
	opt,
	ordered,
	PersonId,
	SelectionRowKey,
	SessionId,
	type Static,
	str,
	type ThingId,
	union,
	WorkspaceId,
} from "@earendil-works/p4/v1";
import { ATTENTION, type Attention, RowMarks, RowSummary } from "./contract.ts";
import { type Mark, MarkName, type MarkValue } from "./marks.ts";
import type { SummaryFieldRef } from "./summary.ts";
import type { WorkspaceKind } from "./workspace.ts";

/** A number field a view compares or sorts by: a fact or a summary field. */
const NumberField = union([
	oneOf("touchedAt", "madeAt"),
	str({ pattern: "^summary\\.[a-zA-Z][a-zA-Z0-9]*$", max: 80 }),
]);

/** One condition of a view's `where` (see the file's head). */
const Condition = union([
	/**
	 * The field is within the last `ms` milliseconds: after `now - ms` (a row without it: no). The World takes a row out
	 * when its field ages past the window (`expiries.ts`).
	 */
	obj({ op: lit("within"), field: NumberField, ms: int({ min: 1 }) }),
	/** The row's attention is one of these. */
	obj({ op: lit("attention"), values: arr(oneOf(...ATTENTION), { max: 4 }) }),
	/** The viewer's mark on the row has this value (its fallback when none is stored). */
	obj({ op: lit("mine"), mark: MarkName, value: union([bool(), num(), str({ max: 200 })]) }),
	/** The viewer's mark on the row (a number) is before the row's field: a read-at before `touchedAt` is unread. */
	obj({ op: lit("before"), mark: MarkName, field: NumberField }),
]);

/** One condition (see `Condition`). */
export type Condition = Static<typeof Condition>;

/**
 * Which rows a view keeps: one condition, or any or all of several (one level: what lists ask). As many as the spec
 * names: a spec is the server's (a plugin's code), never a page's, so no wire input bounds it.
 */
export const Where = union([
	Condition,
	obj({ op: lit("or"), conditions: arr(Condition, { min: 1 }) }),
	obj({ op: lit("and"), conditions: arr(Condition, { min: 1 }) }),
]);

/** Which rows a view keeps (see `Where`). */
export type Where = Static<typeof Where>;

/**
 * One sort key: a fact, a summary field or a mark (ascending or descending; a summary field holding texts ascending,
 * folded as names are), or a text (ascending). Missing values sort last.
 */
export const Sort = union([
	obj({ by: oneOf("touchedAt", "madeAt"), dir: oneOf("asc", "desc") }),
	obj({ by: lit("summary"), field: str({ pattern: "^[a-zA-Z][a-zA-Z0-9]*$", max: 72 }), dir: oneOf("asc", "desc") }),
	obj({ by: oneOf("name", "kind", "where"), dir: lit("asc") }),
	obj({ by: lit("mark"), mark: MarkName, dir: oneOf("asc", "desc") }),
]);

/** One sort key (see `Sort`). */
export type Sort = Static<typeof Sort>;

/**
 * Whose eyes: a person, the server (for any workspace id, one of no workspace an empty view, seeing every row, with no
 * marks), or a group (as one who is in it alone); for the lists the things layer builds itself (a workspace's
 * children) also a session's agent.
 */
export const Viewer = union([
	obj({ kind: lit("person"), person: PersonId }),
	obj({ kind: lit("group"), group: GroupId }),
	obj({ kind: lit("agent"), session: SessionId }),
	obj({ kind: lit("server") }),
]);

/** Whose eyes (see `Viewer`). */
export type Viewer = Static<typeof Viewer>;

/** What `Rows` may say: these kinds (thing and workspace kinds), the kinds implementing an interface, or all. */
const ROWS = [
	obj({ kind: lit("kinds"), kinds: arr(KindName) }),
	obj({ kind: lit("interface"), interface: KindName }),
	obj({ kind: lit("all") }),
] as const;

/** Which rows a registered Selection selects (see `ROWS`). */
export const Rows = union([...ROWS]);

/** Which rows a registered Selection selects (see `Rows`). */
export type Rows = Static<typeof Rows>;

/**
 * Which rows a view selects: `Rows`, or every workspace line, of a registered kind or not (a children list's level,
 * which the things layer builds itself: never a registered one, so no plugin's spec names it).
 */
const ViewRows = union([...ROWS, obj({ kind: lit("lines") })]);

/** What a registered Selection says (a `ViewSpec` without its viewer and workspace). */
const SELECTION = {
	rows: Rows,
	/** `here`: right in `under`; `below`: anywhere under it but inside leaves (sessions); `everything`: theirs too. */
	depth: oneOf("here", "below", "everything"),
	where: opt(Where),
	/** At most two number or mark keys, then at most one text key (the key breaks ties). */
	sort: arr(Sort, { max: 3 }),
	/** Rows grouped by where they are (the names down to their workspace) or by kind, groups in that order. */
	group: opt(oneOf("where", "kind")),
};

/** A registered Selection's spec (see the file's head). */
export const SelectionSpec = obj(SELECTION);

/** A registered Selection's spec (see `SelectionSpec`). */
export type SelectionSpec = Static<typeof SelectionSpec>;

/** A view (see the file's head). */
export const ViewSpec = obj({ viewer: Viewer, under: WorkspaceId, ...SELECTION, rows: ViewRows });

/** A view (see `ViewSpec`). */
export type ViewSpec = Static<typeof ViewSpec>;

/** What a view says besides its viewer and workspace: a registered spec, or one the things layer builds. */
export type ViewShape = Omit<ViewSpec, "viewer" | "under">;

/**
 * A Selection as a plugin registers it and a page names it: its name (`<plugin>.<selection>`) and its spec; `K` its
 * rows' key (`RowKeyOf` its kinds).
 */
export type Selection<K extends SelectionRowKey = SelectionRowKey> = {
	readonly name: string;
	readonly spec: SelectionSpec;
	/** Type only: its rows' key (absent at runtime). */
	readonly "~row"?: K;
};

/** Which kinds a Selection selects: these kinds (tokens), the kinds implementing an interface, or every kind. */
export type SelectionKinds =
	| readonly { readonly name: KindName }[]
	| { readonly implementing: { readonly name: KindName } }
	| "all";

/**
 * A Selection as its plugin writes it: kinds as tokens, `where` built by the helpers (`anyOf`, `touchedWithin`, ...).
 */
export type SelectionDefinition = Omit<SelectionSpec, "rows"> & { readonly kinds: SelectionKinds };

/**
 * The key of a Selection's rows over `kinds`: a workspace's id over workspace kinds only, a thing's over thing kinds
 * only, either over both, an interface or every kind.
 */
export type RowKeyOf<Kinds extends SelectionKinds> = Kinds extends readonly (infer Token)[]
	? Token extends { readonly kind: "thing" }
		? ThingId
		: Token extends WorkspaceKind
			? WorkspaceId
			: SelectionRowKey
	: SelectionRowKey;

/**
 * Defines Selection `name` (`<plugin>.<selection>`, made by `plugin(...).selection`): its spec's data from
 * `definition`'s tokens, checked here against its schema (it is code, so a wrong one is the plugin's bug, thrown at
 * load) and the sort rule the schema can't state. What the World checks when a view opens (a mark nobody declares, a
 * summary field a selected kind lacks) depends on what is installed then.
 */
export function defineSelection<const K extends SelectionKinds>(
	name: string,
	definition: SelectionDefinition & { readonly kinds: K },
): Selection<RowKeyOf<K>> {
	const { kinds, ...rest } = definition;
	const spec: SelectionSpec = { ...rest, rows: rowsOf(kinds) };
	const reason = checkValue(SelectionSpec, spec) ?? sortRefusal(spec.sort);
	if (reason !== undefined) throw new Error(`defineSelection: ${name}: ${reason}`);
	return { name, spec };
}

/** The spec's `rows` for `kinds`. */
function rowsOf(kinds: SelectionKinds): Rows {
	if (kinds === "all") return ALL;
	if (isTokens(kinds)) return { kind: "kinds", kinds: kinds.map(({ name }) => name) };
	return { kind: "interface", interface: kinds.implementing.name };
}

/**
 * Whether `kinds` lists kinds' tokens (else it names an interface): the array is what tells the two apart, the
 * definition's shape (no tag), and `Array.isArray` doesn't narrow a readonly array.
 */
function isTokens(kinds: Exclude<SelectionKinds, "all">): kinds is readonly { readonly name: KindName }[] {
	return Array.isArray(kinds);
}

const ALL: Rows = { kind: "all" };

/** A fact or a summary field a condition compares: `touchedAt`, `madeAt`, or a summary's field (`Summary.field`). */
export type ConditionField = "touchedAt" | "madeAt" | SummaryFieldRef;

/**
 * The rows whose `field` (`touchedAt` when left out) is within the last `ms` milliseconds; a row leaves when its field
 * ages past the window.
 */
export function touchedWithin(ms: number, field: ConditionField = "touchedAt"): Condition {
	return { op: "within", field: fieldName(field), ms };
}

/** The rows whose attention is one of `values`. */
export function attention(...values: readonly Attention[]): Condition {
	return { op: "attention", values: [...values] };
}

/** The rows the viewer's number mark `mark` (a read-at) is before `field` on: unread since they last read it. */
export function unread(mark: Pick<Mark<number>, "name">, field: ConditionField): Condition {
	return { op: "before", mark: mark.name, field: fieldName(field) };
}

/** The rows the viewer's mark `mark` has `value` on (its fallback when none is stored). */
export function marked<T extends MarkValue>(mark: Pick<Mark<T>, "name">, value: T): Condition {
	return { op: "mine", mark: mark.name, value };
}

/** The rows any of `conditions` keeps (one level). */
export function anyOf(...conditions: readonly Condition[]): Where {
	return { op: "or", conditions: [...conditions] };
}

/** The rows all of `conditions` keep (one level). */
export function allOf(...conditions: readonly Condition[]): Where {
	return { op: "and", conditions: [...conditions] };
}

/** A condition field's name in the spec: a fact's, or `summary.<field>`. */
function fieldName(field: ConditionField): Static<typeof NumberField> {
	return typeof field === "string" ? field : `summary.${field.field}`;
}

/** Why `sort` breaks the sort rule (at most two number or mark keys, then at most one text key, last), or none. */
export function sortRefusal(sort: readonly Sort[]): string | undefined {
	const texts = sort.filter((key) => key.by === "name" || key.by === "kind" || key.by === "where");
	return sort.length - texts.length > 2 || texts.length > 1 || (texts.length === 1 && sort.at(-1) !== texts[0])
		? "a Selection sorts by at most two numbers, then at most one text"
		: undefined;
}

/**
 * A row as a Selection shows it, for any kind: the one row shape (`row`: a line's workspace id or a thing's; its kind,
 * name, facts, summary (`null`: none, or not migrated yet) and every mark the viewer has on it, by name), where it is
 * (`parent`: a workspace's parent, the workspace a thing lives in), and its place in the order (`SelectionRowOrder`): `g` its
 * group (its kind, or where it is: the folded names down to it of the workspaces its viewer is present in, an id for
 * one they aren't, so no hidden name leaves the server; `""` ungrouped), each of the two keys as three fields, `m`
 * (true when the row has no value: it sorts last either way), `n` (a number's value, negated for a descending key; 0
 * when missing or a text) and `s` (a text summary field's value folded as names are, `""` otherwise), and `t` its text
 * key (`""` for none).
 */
export const SelectionRow = obj({
	row: SelectionRowKey,
	kind: KindName,
	name: str(),
	parent: WorkspaceId,
	touchedAt: EpochMs,
	attention: oneOf(...ATTENTION),
	summary: RowSummary,
	marks: RowMarks,
	g: str(),
	m1: bool(),
	n1: num(),
	s1: str(),
	m2: bool(),
	n2: num(),
	s2: str(),
	t: str(),
});

/** A row as a Selection shows it (see `SelectionRow`), its key a `K` (the Selection's, `RowKeyOf` its kinds). */
export type SelectionRow<K extends SelectionRowKey = SelectionRowKey> = Static<typeof SelectionRow> & {
	readonly row: K;
};

/** A Selection's rows in its order (see `SelectionRow`): what its list declares, the row's key last. */
export const SelectionRowOrder = ordered(SelectionRow, {
	key: ["row"],
	order: ["g", "m1", "n1", "s1", "m2", "n2", "s2", "t", "row"],
});
