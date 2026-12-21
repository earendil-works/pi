// Durable's and the harness's values as the debug view sends them: plain JSON. Functions (a tool's `execute`, a
// settings getter's closure) are left out, and an image's base64 bytes are replaced by their size, so an entry with a
// screenshot costs the page a line instead of megabytes. Everything else is sent whole: the view is for reading what
// is stored, so it cuts nothing silently.

import type { JsonLike } from "./own.ts";

/** `value` as JSON the debug view can send: see the file's head. Cycles (none in stored data) become `"[cycle]"`. */
export function rawJson(value: unknown): JsonLike {
	return walk(value, new Set());
}

/** One value of `rawJson`, `seen` the objects on the path to it. */
function walk(value: unknown, seen: Set<object>): JsonLike {
	switch (typeof value) {
		case "string":
		case "boolean":
			return value;
		case "number":
			return Number.isFinite(value) ? value : String(value);
		case "bigint":
			return value.toString();
		case "object":
			return value === null ? null : objectOf(value, seen);
		default:
			// A function, a symbol, `undefined`: nothing JSON would keep.
			return null;
	}
}

/** An object or array of `rawJson`, an image block's bytes replaced by their size. */
function objectOf(value: object, seen: Set<object>): JsonLike {
	if (seen.has(value)) return "[cycle]";
	seen.add(value);
	try {
		if (Array.isArray(value)) return value.map((item) => walk(item, seen));
		if (value instanceof Uint8Array) return { bytes: value.byteLength };
		const record = value as Record<string, unknown>;
		const out: Record<string, JsonLike> = {};
		for (const [key, item] of Object.entries(record)) {
			if (typeof item === "function" || item === undefined) continue;
			out[key] = key === "data" && isImage(record) && typeof item === "string" ? imageBytes(item) : walk(item, seen);
		}
		return out;
	} finally {
		seen.delete(value);
	}
}

/** Whether `record` is a model message's image block (pi-ai's `ImageContent`). */
function isImage(record: Record<string, unknown>): boolean {
	return record.type === "image" && typeof record.mimeType === "string";
}

/** What stands for an image's base64 `data`: its decoded size. */
function imageBytes(base64: string): string {
	const bytes = Math.floor((base64.length * 3) / 4);
	return `[image: ${bytes} bytes]`;
}
