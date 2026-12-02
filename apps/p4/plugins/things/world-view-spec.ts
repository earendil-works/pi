// A view's spec (target §14, "Views"): what a screen asks the World for, as data. Whose eyes (`viewer`: a person, or a
// group seen as a member who is in it alone), which rows (`of`: kinds, the kinds implementing an interface, or every
// kind), where (`under` a workspace, `depth`: right in it, anywhere below but inside sessions' leaves, or everything),
// which of them (`where`, a small tagged expression over the row's facts, its summary's declared fields, the viewer's
// marks and the screen's `since` and `keep`), and in which order (`sort`, then `group`). Marks and summary fields are
// named; the World refuses a spec naming a mark nobody declares or a summary field a selected kind doesn't declare.
// The rows a view holds are the cached records themselves (`world-view.ts`); a page reads them through a list window.
//
// A plugin registers what a screen shows as a World view by name (`defineWorldView`, served with `serveWorldViews`): its
// spec without the viewer (the caller), the scope (the screen's workspace), `since` and `keep` (the screen's, sent to
// its list object): a page names a registered view, never sends a spec. A row carries the view's order as fields of its
// own (`ViewRow`'s `g`, `m1`, `n1`, `s1`, `m2`, `n2`, `s2`, `t` and its `id`, `ViewRowOrder`), so a list's kept end, which Chord
// keeps as those fields, is restored exactly after a restart.
//
// Import order: `/v1` is the entry (see `contract.ts`).

import {
	arr,
	bool,
	checkValue,
	int,
	type JsonValue,
	lit,
	map,
	nul,
	num,
	obj,
	oneOf,
	opt,
	ordered,
	type Schema,
	type Static,
	str,
	union,
	unknown,
} from "@earendil-works/p4/v1";
import { ATTENTION } from "./contract.ts";

/** A number field a view compares or sorts by: a fact or a summary field. */
const NumberField = union([
	oneOf("touchedAt", "madeAt"),
	str({ pattern: "^summary\\.[a-zA-Z][a-zA-Z0-9]*$", max: 80 }),
]);

/** A mark's name (`<plugin>.<mark>`). */
const MarkName = str({ max: 200 });

/** One condition of a view's `where` (see the file's head). */
const Condition = union([
	/** The field is after the screen's `since` (a row without it: no). */
	obj({ op: lit("since"), field: NumberField }),
	/** The row's attention is one of these. */
	obj({ op: lit("attention"), values: arr(oneOf(...ATTENTION), { max: 4 }) }),
	/** The viewer's mark on the row has this value (its fallback when none is stored). */
	obj({ op: lit("mine"), mark: MarkName, value: union([bool(), num(), str({ max: 200 })]) }),
	/** The viewer's mark on the row (a number) is before the row's field: a read-at before `touchedAt` is unread. */
	obj({ op: lit("before"), mark: MarkName, field: NumberField }),
	/** The row is one of the screen's `keep` (a session open now). */
	obj({ op: lit("kept") }),
]);

/** One condition (see `Condition`). */
export type Condition = Static<typeof Condition>;

/**
 * Which rows a view keeps: one condition, or any or all of several (one level: what lists ask). As many as the spec
 * names: a spec is the server's (a plugin's code), never a page's, so no wire input bounds it.
 */
export const Where = union([
	Condition,
	obj({ op: lit("or"), of: arr(Condition, { min: 1 }) }),
	obj({ op: lit("and"), of: arr(Condition, { min: 1 }) }),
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

/** Whose eyes: a person, or a group (as one who is in it alone). */
export const Viewer = union([obj({ kind: lit("person"), person: str() }), obj({ kind: lit("group"), group: str() })]);

/** Whose eyes (see `Viewer`). */
export type Viewer = Static<typeof Viewer>;

/** What `Of` may say: these kinds (thing and workspace kinds), the kinds implementing an interface, or all. */
const OF = [
	obj({ kind: lit("kinds"), kinds: arr(str()) }),
	obj({ kind: lit("interface"), name: str() }),
	obj({ kind: lit("all") }),
] as const;

/** Which rows a registered World view selects (see `OF`). */
export const Of = union([...OF]);

/** Which rows a registered World view selects (see `Of`). */
export type Of = Static<typeof Of>;

/**
 * Which rows a view selects: `Of`, or every workspace kind (a children list's view, which the things layer builds
 * itself: never a registered one, so no plugin's spec names it).
 */
const ViewOf = union([...OF, obj({ kind: lit("workspaces") })]);

/** What a registered World view says (a `ViewSpec` without its viewer, scope, `since` and `keep`). */
const WORLD_VIEW = {
	of: Of,
	/** `here`: right in `under`; `below`: anywhere under it but inside leaves (sessions); `everything`: theirs too. */
	depth: oneOf("here", "below", "everything"),
	where: opt(Where),
	/** At most two number or mark keys, then at most one text key (the key breaks ties). */
	sort: arr(Sort, { max: 3 }),
	/** Rows grouped by where they are (the names down to their workspace) or by kind, groups in that order. */
	group: opt(oneOf("where", "kind")),
};

/** A registered World view's spec (see the file's head). */
export const WorldViewSpec = obj(WORLD_VIEW);

/** A registered World view's spec (see `WorldViewSpec`). */
export type WorldViewSpec = Static<typeof WorldViewSpec>;

/** A view (see the file's head). */
export const ViewSpec = obj({
	viewer: Viewer,
	under: str(),
	...WORLD_VIEW,
	of: ViewOf,
	since: opt(int()),
	/** The screen's rows kept whatever `where` says (its open sessions): as many as it has open. */
	keep: opt(arr(str())),
});

/** A view (see `ViewSpec`). */
export type ViewSpec = Static<typeof ViewSpec>;

/** What a view says besides its viewer, scope, `since` and `keep`: a registered spec, or one the things layer builds. */
export type ViewShape = Omit<ViewSpec, "viewer" | "under" | "since" | "keep">;

/** A World view as a plugin registers it and a page names it: its name (`<plugin>.<view>`) and its spec. */
export type WorldView = { readonly name: string; readonly spec: WorldViewSpec };

/** A World view's name: a plugin's name, a dot, the view's (lowercase words joined by `-`). */
const WORLD_VIEW_NAME = /^[a-z][a-z0-9-]*\.[a-z][a-z0-9-]*$/;

/**
 * Defines World view `name` (`<plugin>.<view>`) of `spec`, checked here: the spec against its schema (it is code, so a
 * wrong one is the plugin's bug, thrown at load) and the sort rule the schema can't state. What the World checks when
 * a view opens (a mark nobody declares, a summary field a selected kind lacks) depends on what is installed then.
 */
export function defineWorldView(name: string, spec: WorldViewSpec): WorldView {
	if (!WORLD_VIEW_NAME.test(name)) throw new Error(`defineWorldView: "${name}" is no <plugin>.<view>`);
	const reason = checkValue(WorldViewSpec, spec) ?? sortRefusal(spec.sort);
	if (reason !== undefined) throw new Error(`defineWorldView: ${name}: ${reason}`);
	return { name, spec };
}

/** Why `sort` breaks the sort rule (at most two number or mark keys, then at most one text key, last), or none. */
export function sortRefusal(sort: readonly Sort[]): string | undefined {
	const texts = sort.filter((key) => key.by === "name" || key.by === "kind" || key.by === "where");
	return sort.length - texts.length > 2 || texts.length > 1 || (texts.length === 1 && sort.at(-1) !== texts[0])
		? "a view sorts by at most two numbers, then at most one text"
		: undefined;
}

/** A summary's field value: strict JSON, checked at its write (`row-facts.ts`), which `unknown` can't say. */
const SummaryValue = unknown() as Schema<JsonValue>;

/**
 * A row as a view shows it, for any kind: its id (a link's: `<thing>@<workspace>`), where it is (a workspace's parent,
 * a thing's link), its kind, name, facts, summary (`null`: none, or not migrated yet) and the viewer's marks the view
 * reads, by name; and its place in the view's order (`ViewRowOrder`): `g` its group (its kind, or where it is: the
 * folded names down to it of the workspaces its viewer is present in, an id for one they aren't, so no hidden name
 * leaves the server; `""` ungrouped), each of the view's two keys as three fields, `m` (true when the row has no
 * value: it sorts last either way), `n` (a number's value, negated for a descending key; 0 when missing or a text) and
 * `s` (a text summary field's value folded as names are, `""` otherwise), and `t` its text key (`""` for none).
 */
export const ViewRow = obj({
	id: str(),
	g: str(),
	m1: bool(),
	n1: num(),
	s1: str(),
	m2: bool(),
	n2: num(),
	s2: str(),
	t: str(),
	at: str(),
	kind: str(),
	name: str(),
	touchedAt: int(),
	attention: oneOf(...ATTENTION),
	summary: union([map(SummaryValue), nul()]),
	marks: map(union([bool(), num(), str()])),
});

/** A row as a view shows it (see `ViewRow`). */
export type ViewRow = Static<typeof ViewRow>;

/** A view's rows in its order (see `ViewRow`): what a World view's list declares, the id last. */
export const ViewRowOrder = ordered(ViewRow, {
	key: ["id"],
	order: ["g", "m1", "n1", "s1", "m2", "n2", "s2", "t", "id"],
});
