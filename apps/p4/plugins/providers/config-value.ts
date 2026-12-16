// pi's grammar of a configured value (a key or a header value in models.json, an owner's key value in the app): a
// leading `!` makes the rest a command whose output is the value; otherwise the text is a template where `$NAME` and
// `${NAME}` read a variable, `$$` is a literal `$` and `$!` a literal `!`. Pure: the variables and commands are read
// by the caller (`provider-variables.ts`, `key-commands.ts`). Only a file's entries and an owner's values are parsed;
// what anyone else types in the app is a literal.

/** One part of a template: literal text, or a variable read when the value is used. */
export type TemplatePart =
	| { readonly kind: "literal"; readonly value: string }
	| { readonly kind: "variable"; readonly name: string };

/** A parsed value: a command (its text, the leading `!` taken off), or a template. */
export type ConfigValueRef =
	| { readonly kind: "command"; readonly command: string }
	| { readonly kind: "template"; readonly parts: readonly TemplatePart[] };

/** A template resolved: its value, or the variables it names that are unset or empty. */
export type Resolved =
	| { readonly kind: "value"; readonly value: string }
	| { readonly kind: "missing"; readonly names: readonly string[] };

/** Parses `text` as pi does (`resolve-config-value.ts`). */
export function parseConfigValue(text: string): ConfigValueRef {
	if (text.startsWith("!")) return { kind: "command", command: text.slice(1) };
	return { kind: "template", parts: templateParts(text) };
}

/** The variables `ref` reads, each once, in order; none for a command. */
export function variablesOf(ref: ConfigValueRef): string[] {
	if (ref.kind === "command") return [];
	const names: string[] = [];
	for (const part of ref.parts) if (part.kind === "variable" && !names.includes(part.name)) names.push(part.name);
	return names;
}

/** Whether `text` is a reference: a command, or a template reading a variable (escapes alone are literals). */
export function isReference(text: string): boolean {
	const ref = parseConfigValue(text);
	return ref.kind === "command" || ref.parts.some((part) => part.kind === "variable");
}

/**
 * Template `parts` with each variable's value from `variable` (`undefined`: unset); an empty value counts as unset, as
 * in pi.
 */
export function resolveTemplate(
	parts: readonly TemplatePart[],
	variable: (name: string) => string | undefined,
): Resolved {
	let value = "";
	const missing: string[] = [];
	for (const part of parts) {
		if (part.kind === "literal") {
			value += part.value;
			continue;
		}
		const read = variable(part.name);
		if (read === undefined || read === "") {
			if (!missing.includes(part.name)) missing.push(part.name);
		} else value += read;
	}
	return missing.length > 0 ? { kind: "missing", names: missing } : { kind: "value", value };
}

/** A variable's name as pi reads it. */
const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** A variable's name at the start of a text. */
const NAME_PREFIX = /^[A-Za-z_][A-Za-z0-9_]*/;

/** The parts of template `text`, literal runs joined. */
function templateParts(text: string): TemplatePart[] {
	const parts: TemplatePart[] = [];
	const literal = (value: string) => {
		if (value === "") return;
		const last = parts.at(-1);
		if (last?.kind === "literal") parts[parts.length - 1] = { kind: "literal", value: last.value + value };
		else parts.push({ kind: "literal", value });
	};
	let at = 0;
	while (at < text.length) {
		const dollar = text.indexOf("$", at);
		if (dollar < 0) {
			literal(text.slice(at));
			break;
		}
		literal(text.slice(at, dollar));
		const next = text[dollar + 1];
		if (next === "$" || next === "!") {
			literal(next);
			at = dollar + 2;
			continue;
		}
		if (next === "{") {
			const end = text.indexOf("}", dollar + 2);
			if (end < 0) {
				literal("$");
				at = dollar + 1;
				continue;
			}
			const name = text.slice(dollar + 2, end);
			if (NAME.test(name)) parts.push({ kind: "variable", name });
			else literal(text.slice(dollar, end + 1));
			at = end + 1;
			continue;
		}
		const name = NAME_PREFIX.exec(text.slice(dollar + 1))?.[0];
		if (name !== undefined) {
			parts.push({ kind: "variable", name });
			at = dollar + 1 + name.length;
			continue;
		}
		literal("$");
		at = dollar + 1;
	}
	return parts;
}
