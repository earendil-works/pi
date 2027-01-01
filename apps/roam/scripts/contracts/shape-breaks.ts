// What a newer shape breaks for code written against an older one (`shapeBreaks`): the same question TypeScript's
// assignability answers, asked of two releases' types as data (`type-shapes.ts`), with the member it is about named.
// Who makes the value decides: a plugin that gives an entry breaks by a new required member, one that reads a value by
// a member gone; an optional member more breaks neither. A function turns it around for what it takes.

import type { Shape, Shapes } from "./type-shapes.ts";

/** Who makes the value: a plugin (`gives`, an entry it contributes) or Pi Roam (`gets`, a value the plugin reads). */
export type Side = "gives" | "gets";

/** A shape with the named types it refers to. */
export type Typed = { readonly shape: Shape; readonly types: Shapes };

/**
 * What the change from `before` to `now` breaks for a plugin written against `before` that `side`s the value: each a
 * sentence naming the member, by the named type it is in, or by `name` for what is written in place. None for an
 * addition it need not know of.
 */
export function shapeBreaks(before: Typed, now: Typed, side: Side, name: string): readonly string[] {
	return [...new Set(new Comparison(before.types, now.types).breaks(before.shape, now.shape, side, name))];
}

const OTHER: Readonly<Record<Side, Side>> = { gives: "gets", gets: "gives" };

/** React's own names of a component: its argument is what the component is given. */
const COMPONENTS: ReadonlySet<string> = new Set(["ComponentType", "FunctionComponent", "FC", "ComponentClass"]);

type Members = Readonly<Record<string, Shape>>;
type Call = { readonly takes: readonly Shape[]; readonly gives: Shape };

class Comparison {
	readonly #before: Shapes;
	readonly #now: Shapes;
	/** What each pair of named types breaks, by side; none while it is being compared, so a ring of types ends. */
	readonly #compared = new Map<string, readonly string[]>();

	constructor(before: Shapes, now: Shapes) {
		this.#before = before;
		this.#now = now;
	}

	breaks(before: Shape, now: Shape, side: Side, at: string): readonly string[] {
		if (typeof before === "string" || typeof now === "string" || !("ref" in before) || !("ref" in now))
			return this.#partBreaks(before, now, side, at);
		const pair = `${side}\n${before.ref}\n${now.ref}`;
		const known = this.#compared.get(pair);
		if (known !== undefined) return known;
		this.#compared.set(pair, []);
		const found = this.#partBreaks(before, now, side, written(now));
		this.#compared.set(pair, found);
		return found;
	}

	#partBreaks(before: Shape, now: Shape, side: Side, at: string): readonly string[] {
		const [a, b] = [this.#followed(before, this.#before), this.#followed(now, this.#now)];
		const [given, known] = side === "gives" ? [a, b] : [b, a];
		if (known === "unknown" || known === "any" || given === "any" || given === "never") return [];
		if (typeof a !== "string" && typeof b !== "string") {
			if ("members" in a && "members" in b) return this.#memberBreaks(a.members, b.members, side, at);
			if ("takes" in a && "takes" in b) return this.#callBreaks(a, b, side, at);
			if ("items" in a && "items" in b) return this.breaks(a.items, b.items, side, `${at}[]`);
			if ("tuple" in a && "tuple" in b && a.tuple.length === b.tuple.length)
				return a.tuple.flatMap((part, index) => this.breaks(part, b.tuple[index]!, side, `${at}[${index}]`));
			if ("named" in a && "named" in b && a.named === b.named && a.of.length === b.of.length) {
				const inner = COMPONENTS.has(a.named) ? OTHER[side] : side;
				return a.of.flatMap((part, index) => this.breaks(part, b.of[index]!, inner, at));
			}
		}
		const isUnion = (shape: Shape) => shape === "boolean" || (typeof shape !== "string" && "oneOf" in shape);
		if (isUnion(a) || isUnion(b)) return this.#unionBreaks(partsOf(a), partsOf(b), side, at);
		if (typeof given === "string" && typeof known === "string" && fits(given, known)) return [];
		return [`${at} was ${written(before)}, is ${written(now)}`];
	}

	/** `shape`, a named type of Pi Roam's as what it is. */
	#followed(shape: Shape, types: Shapes): Shape {
		return typeof shape !== "string" && "ref" in shape ? this.#followed(types[shape.ref]!, types) : shape;
	}

	#memberBreaks(before: Members, now: Members, side: Side, at: string): readonly string[] {
		const found: string[] = [];
		const [old, current] = [membersOf(before), membersOf(now)];
		for (const [name, was] of old) {
			const is = current.get(name);
			if (is === undefined) {
				found.push(`${at}.${name} is gone`);
				continue;
			}
			if (side === "gives" && was.optional && !is.optional) found.push(`${at}.${name} is required now`);
			if (side === "gets" && !was.optional && is.optional) found.push(`${at}.${name} may be missing now`);
			// Without the `undefined` its being optional adds: that was told.
			const loose = was.optional !== is.optional;
			const [a, b] = loose ? [withoutUndefined(was.shape), withoutUndefined(is.shape)] : [was.shape, is.shape];
			found.push(...this.breaks(a, b, side, `${at}.${name}`));
		}
		if (side === "gives")
			for (const [name, { optional }] of current)
				if (!old.has(name) && !optional) found.push(`${at}.${name} is new and required`);
		return found;
	}

	#callBreaks(before: Call, now: Call, side: Side, at: string): readonly string[] {
		const found: string[] = [];
		for (const [index, was] of before.takes.entries()) {
			const is = now.takes[index];
			if (is !== undefined) found.push(...this.breaks(was, is, OTHER[side], `${at}(argument ${index + 1})`));
			// One a plugin calls may take less than it passes: that hurts nobody.
			else if (side === "gives") found.push(`${at} is no longer called with its argument ${index + 1}`);
		}
		if (side === "gets")
			for (const [index, is] of now.takes.slice(before.takes.length).entries())
				if (!partsOf(this.#followed(is, this.#now)).includes("undefined"))
					found.push(`${at} takes an argument ${before.takes.length + index + 1} now`);
		return [...found, ...this.breaks(before.gives, now.gives, side, `${at}()`)];
	}

	/** Each part its maker may hand over has to be one the other side knows. */
	#unionBreaks(before: readonly Shape[], now: readonly Shape[], side: Side, at: string): readonly string[] {
		const [given, known] = side === "gives" ? [before, now] : [now, before];
		return given.flatMap((part) => {
			let same: readonly string[] | undefined;
			for (const other of known) {
				const breaks = side === "gives" ? this.breaks(part, other, side, at) : this.breaks(other, part, side, at);
				if (breaks.length === 0) return [];
				// The same part, changed: what changed in it says more than that it is another.
				if (tagOf(part, side === "gives" ? this.#before : this.#now) === undefined) continue;
				const [mine, theirs] = side === "gives" ? [this.#before, this.#now] : [this.#now, this.#before];
				if (tagOf(part, mine) === tagOf(other, theirs)) same = breaks;
			}
			if (same !== undefined) return same;
			return [side === "gives" ? `${at} no longer takes ${written(part)}` : `${at} may be ${written(part)} now`];
		});
	}
}

/** What tells part `shape` of a union from the others: its `kind` or `type`, else its name; none for a plain one. */
function tagOf(shape: Shape, types: Shapes): string | undefined {
	if (typeof shape === "string") return undefined;
	if (!("ref" in shape)) return "members" in shape ? tagIn(shape.members) : undefined;
	const followed = types[shape.ref]!;
	return (
		(typeof followed !== "string" && "members" in followed ? tagIn(followed.members) : undefined) ?? written(shape)
	);
}

function tagIn({ kind, type }: Members): string | undefined {
	const tag = kind ?? type;
	return typeof tag === "string" ? tag : undefined;
}

/** Whether a value written as `given` is one written as `known`: a literal or a branded one of its primitive. */
function fits(given: string, known: string): boolean {
	if (given === known) return true;
	if (known === "string") return /^["`]/.test(given) || given.startsWith("string & ");
	if (known === "number") return /^-?\d/.test(given) || given.startsWith("number & ");
	return known === "void" && given === "undefined";
}

/** A union's parts, a part's own alone; `boolean` is two. */
function partsOf(shape: Shape): readonly Shape[] {
	if (shape === "boolean") return ["false", "true"];
	return typeof shape !== "string" && "oneOf" in shape ? shape.oneOf : [shape];
}

function withoutUndefined(shape: Shape): Shape {
	const parts = partsOf(shape).filter((part) => part !== "undefined");
	return parts.length === 1 ? parts[0]! : { oneOf: parts };
}

/** Members by their bare names, each with whether it is optional. */
function membersOf(members: Members): ReadonlyMap<string, { readonly shape: Shape; readonly optional: boolean }> {
	return new Map(
		Object.entries(members).map(([name, shape]) => {
			const optional = name.endsWith("?");
			return [optional ? name.slice(0, -1) : name, { shape, optional }] as const;
		}),
	);
}

/** `shape` in a few words: a named type by its name. */
function written(shape: Shape): string {
	if (typeof shape === "string") return shape;
	if ("ref" in shape) return shape.ref.split(" ")[1]!;
	if ("named" in shape) return shape.named;
	if ("items" in shape) return `${written(shape.items)}[]`;
	if ("oneOf" in shape) return shape.oneOf.map(written).join(" | ");
	if ("takes" in shape) return "a function";
	if ("tuple" in shape) return `[${shape.tuple.map(written).join(", ")}]`;
	const { kind } = shape.members;
	return typeof kind === "string" ? `{ kind: ${kind} }` : `{ ${Object.keys(shape.members).join(", ")} }`;
}
