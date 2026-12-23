// A value of a component test's page for the test process to print: as JSON where that holds it whole, else as text.

/** Whether JSON holds `value` whole: plain data and no more. */
export function isJson(value: unknown): boolean {
	if (value === null || typeof value === "string" || typeof value === "boolean") return true;
	if (typeof value === "number") return Number.isFinite(value) && !Object.is(value, -0);
	if (Array.isArray(value)) return Object.keys(value).length === value.length && value.every(isJson);
	if (typeof value !== "object" || Object.getPrototypeOf(value) !== Object.prototype) return false;
	try {
		JSON.stringify(value);
	} catch {
		return false;
	}
	return Object.getOwnPropertySymbols(value).length === 0 && Object.values(value).every(isJson);
}

/** `value` as text, what JSON leaves out too. */
export function described(value: unknown, depth = 4): string {
	if (typeof value === "string") return JSON.stringify(value);
	if (Object.is(value, -0)) return "-0";
	if (typeof value === "bigint") return `${value}n`;
	if (typeof value === "function") return `[Function: ${value.name}]`;
	if (typeof value !== "object" || value === null) return String(value);
	if (typeof Element !== "undefined" && value instanceof Element)
		return (value.cloneNode(false) as Element).outerHTML.slice(0, 200);
	if (value instanceof Error) return `[${value.name}: ${value.message}]`;
	if (value instanceof Date || value instanceof RegExp || value instanceof URL) return String(value);
	if (depth === 0) return "…";
	const inner = (each: unknown) => described(each, depth - 1);
	const name = (value as { readonly constructor?: { readonly name?: string } }).constructor?.name ?? "null";
	if (value instanceof Map)
		return `Map {${[...value].map(([key, its]) => `${inner(key)} => ${inner(its)}`).join(", ")}}`;
	if (value instanceof Set) return `Set {${[...value].map(inner).join(", ")}}`;
	if (Array.isArray(value)) return `[${Array.from(value, inner).join(", ")}]`;
	const fields = Reflect.ownKeys(value).map((key) => `${String(key)}: ${inner(Reflect.get(value, key))}`);
	return `${name === "Object" ? "" : `${name} `}{${fields.join(", ")}}`;
}
