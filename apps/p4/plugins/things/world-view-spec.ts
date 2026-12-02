// A view's spec (target §14, "Views"): what a screen asks the World for, as data. Whose eyes (`viewer`: a person, or a
// group seen as a member who is in it alone), which rows (`of`: kinds, the kinds implementing an interface, or every
// kind), where (`under` a workspace, `depth`: right in it, anywhere below but inside sessions' leaves, or everything),
// which of them (`where`, a small tagged expression over the row's facts, its summary's declared fields, the viewer's
// marks and the screen's `since` and `keep`), and in which order (`sort`, then `group`). Marks and summary fields are
// named; the World refuses a spec naming a mark nobody declares or a summary field a selected kind doesn't declare.
// The rows a view holds are the cached records themselves (`world-view.ts`); a page reads them through a list window.
//
// Import order: `/v1` is the entry (see `contract.ts`).

import {
	arr,
	bool,
	int,
	lit,
	map,
	nul,
	num,
	obj,
	oneOf,
	opt,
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
 * One sort key: a fact, a summary field or a mark (ascending or descending), or a text (ascending). Missing values sort
 * last.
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

/** Which rows a view selects: these kinds (thing and workspace kinds), the kinds implementing an interface, or all. */
export const Of = union([
	obj({ kind: lit("kinds"), kinds: arr(str()) }),
	obj({ kind: lit("interface"), name: str() }),
	obj({ kind: lit("all") }),
]);

/** Which rows a view selects (see `Of`). */
export type Of = Static<typeof Of>;

/** A view (see the file's head). */
export const ViewSpec = obj({
	viewer: Viewer,
	of: Of,
	under: str(),
	/** `here`: right in `under`; `below`: anywhere under it but inside leaves (sessions); `everything`: theirs too. */
	depth: oneOf("here", "below", "everything"),
	where: opt(Where),
	/** At most two number or mark keys, then at most one text key (the key breaks ties). */
	sort: arr(Sort, { max: 3 }),
	/** Rows grouped by where they are (the names down to their workspace) or by kind, groups in that order. */
	group: opt(oneOf("where", "kind")),
	since: opt(int()),
	/** The screen's rows kept whatever `where` says (its open sessions): as many as it has open. */
	keep: opt(arr(str())),
});

/** A view (see `ViewSpec`). */
export type ViewSpec = Static<typeof ViewSpec>;

/**
 * A row as a view shows it, for any kind: its id (a link's: `<thing>@<workspace>`), where it is (a workspace's parent,
 * a thing's link), its kind, name, facts, summary (`null`: none, or not migrated yet) and the viewer's marks the view
 * reads, by name.
 */
export const ViewRow = obj({
	id: str(),
	at: str(),
	kind: str(),
	name: str(),
	touchedAt: int(),
	attention: oneOf(...ATTENTION),
	summary: union([map(unknown()), nul()]),
	marks: map(union([bool(), num(), str()])),
});

/** A row as a view shows it (see `ViewRow`). */
export type ViewRow = Static<typeof ViewRow>;
