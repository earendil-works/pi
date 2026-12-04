// What a message carries for a pill (a workspace, a session, a model, a machine, a file): a self-closing tag with the
// thing's ids and names, written by a mention source and read back by whoever shows a sent message. Plain functions:
// `/v1/web` re-exports them, so the base bundle carries this file.

/** What a pill in a message stands for: a workspace, a session, a model, a machine or a file. */
export type ReferenceKind = "workspace" | "session" | "model" | "machine" | "file";

/** A reference's tag read back: its kind and its attributes. */
export type Reference = {
	readonly kind: ReferenceKind;
	readonly attributes: Readonly<Record<string, string>>;
};

const REFERENCE_KINDS: ReadonlySet<string> = new Set<ReferenceKind>([
	"workspace",
	"session",
	"model",
	"machine",
	"file",
]);

/**
 * The tag a message carries for a reference: `<kind a="…" b="…"/>`, its attributes in order, empty ones left out,
 * `&`, `"`, `<` and `>` escaped (a name with `>` in it must not end the tag).
 */
export function referenceTag(kind: ReferenceKind, attributes: Readonly<Record<string, string | undefined>>): string {
	const written = Object.entries(attributes)
		.filter((entry): entry is [string, string] => entry[1] !== undefined && entry[1] !== "")
		.map(([name, value]) => ` ${name}="${escaped(value)}"`)
		.join("");
	return `<${kind}${written}/>`;
}

/** A tag `referenceTag` wrote, anywhere in a text: its kind and its attributes' text. */
const TAG = /<([a-z]+)((?:\s+[a-z_-]+="[^"]*")*)\s*\/>/g;

/** A reference's tag read back (`referenceTag`'s, the whole of `text`); anything else: `undefined`. */
export function parseReference(text: string): Reference | undefined {
	const parts = referenceParts(text.trim());
	const only = parts[0];
	return parts.length === 1 && only?.kind === "reference" ? only.reference : undefined;
}

/** A text split at its reference tags: its words, and each tag read back, in order. */
export type ReferencePart =
	| { readonly kind: "text"; readonly text: string }
	| { readonly kind: "reference"; readonly reference: Reference; readonly tag: string };

/** `text` as its words and the references its tags name, in order; a tag of no reference kind stays words. */
export function referenceParts(text: string): readonly ReferencePart[] {
	const parts: ReferencePart[] = [];
	let at = 0;
	for (const found of text.matchAll(TAG)) {
		const [tag, kind, attributes] = found;
		if (kind === undefined || !REFERENCE_KINDS.has(kind)) continue;
		if (found.index > at) parts.push({ kind: "text", text: text.slice(at, found.index) });
		// Checked against the kinds just above.
		parts.push({ kind: "reference", reference: { kind: kind as ReferenceKind, attributes: read(attributes) }, tag });
		at = found.index + tag.length;
	}
	if (at < text.length) parts.push({ kind: "text", text: text.slice(at) });
	return parts;
}

/** A reference's words: its name, else its title, else its id, else its kind. */
export function referenceLabel(reference: Reference): string {
	const { name, title, id } = reference.attributes;
	return name ?? title ?? id ?? reference.kind;
}

/** A tag's attributes, unescaped. */
function read(text: string | undefined): Record<string, string> {
	const attributes: Record<string, string> = {};
	for (const [, name, value] of (text ?? "").matchAll(/([a-z_-]+)="([^"]*)"/g)) {
		if (name !== undefined && value !== undefined) attributes[name] = unescaped(value);
	}
	return attributes;
}

/** An attribute's value as the tag writes it. */
function escaped(value: string): string {
	return value.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

/** An attribute's value as it was before `escaped`. */
function unescaped(value: string): string {
	return value.replaceAll("&quot;", '"').replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&amp;", "&");
}
