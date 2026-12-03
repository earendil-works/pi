// Schema helpers over p3's (Chord's) schema builders: `literal`, the exact JSON TypeBox's `Type.Literal` built (so the
// schemas keep the JSON they were declared with), `open`, an object that allows properties beyond those it names
// (Chord's `obj` is closed; the data of an entry kind may carry more), and `guard`, a schema's check as a type guard.

import { checkValue, type Schema } from "@earendil-works/p3/v1";

/** `Type.Literal(value)`: the value with its JSON type (`lit` has no `type`). */
export function literal<const V extends string | number | boolean>(value: V): Schema<V> {
	return { type: typeof value, const: value } as Schema<V>;
}

/** `schema`, an object's (`obj`), open to properties it does not name. */
export function open<T>(schema: Schema<T>): Schema<T> {
	const { additionalProperties: _, ...rest } = schema as Schema<T> & { readonly additionalProperties?: unknown };
	return rest as Schema<T>;
}

/** Whether a value has `schema`'s shape, as a type guard (its validator compiled at the first check, then kept). */
export function guard<T>(schema: Schema<T>): (value: unknown) => value is T {
	return (value): value is T => checkValue(schema, value) === undefined;
}
