// The checks every `mcp.json` file's entries share: the agents' files a session's worker reads (`file-config.ts`) and
// this Pi's and its administrator's files the server keeps things from (`pi-file-config.ts`). Pi expands no variables
// (`${NAME}`), and a file never chooses where a credential goes. Their reasons never quote a value (a file holds
// credentials, also in an address's query or a program's arguments): what reaches a report, a log or the agents is the
// check that failed and where in the entry, never what the entry holds. Pure, no host's import.

/** A variable reference, `${NAME}`. */
const VARIABLE = /\$\{[^}]*\}/;

/** Whether `text` holds a variable reference (`${NAME}`), which Pi never expands. */
export function hasVariable(text: string): boolean {
	return VARIABLE.test(text);
}

/** Why a variable reference is refused. */
export const UNEXPANDED = "Pi expands no variables in mcp.json";

/** Whether address `url` (an `http` or `https` URL that parses) carries credentials (`user@`, `user:password@`). */
export function carriesCredentials(url: string): boolean {
	const parsed = new URL(url);
	return parsed.username !== "" || parsed.password !== "";
}

/** The refusal of an address carrying credentials, value-free (each file says where to sign in instead). */
export const ADDRESS_CREDENTIALS = "the address carries credentials (user@ or user:password@)";

/** Where `name`'s entry is in a file's value: a JSON pointer, its name escaped (RFC 6901). */
export function entryPointer(name: string): string {
	return `/mcpServers/${name.replaceAll("~", "~0").replaceAll("/", "~1")}`;
}

/** Whether `value`, parsed JSON, is an object (trust boundary: a file's text). */
export function isObject(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}
