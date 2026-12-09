// How an MCP server is reached as a person types it (`TransportDraft`: text in the fields of `transport-fields.tsx`)
// and as the kind takes it (`McpTransport`): the transport the text gives or what is missing (`checkedTransport`), the
// text a transport shows as (`draftOf`), whether two transports are the same (`sameTransport`, for Settings' Save),
// and the name a transport suggests for a new server (`nameOf`). A command line is quoted as a shell reads it
// (`command-line.ts`).

import type { FolderPath } from "@earendil-works/p4/v1";
import { formatCommandLine, parseCommandLine } from "./command-line.ts";
import type { McpTransport } from "./contract.ts";

/** How a server is reached, as the fields hold it. */
export type TransportDraft = {
	readonly kind: McpTransport["kind"];
	readonly url: string;
	readonly command: string;
	readonly folder: string;
};

/** Nothing typed yet: a web address. */
export const NO_DRAFT: TransportDraft = { kind: "http", url: "", command: "", folder: "" };

/** `transport` as the fields show it. */
export function draftOf(transport: McpTransport): TransportDraft {
	switch (transport.kind) {
		case "http":
			return { ...NO_DRAFT, url: transport.url };
		case "stdio":
			return { kind: "stdio", url: "", command: formatCommandLine(transport), folder: transport.folder ?? "" };
	}
}

/** What the fields give: a transport, or the message key saying what is missing. */
export type Checked =
	| { readonly kind: "ready"; readonly transport: McpTransport }
	| { readonly kind: "missing"; readonly key: "missingUrl" | "missingCommand" | "badFolder" };

/** The transport `draft` gives, or what is missing (see `Checked`). */
export function checkedTransport(draft: TransportDraft): Checked {
	switch (draft.kind) {
		case "http": {
			const url = draft.url.trim();
			return /^https?:\/\/\S+$/.test(url) && URL.canParse(url)
				? { kind: "ready", transport: { kind: "http", url } }
				: { kind: "missing", key: "missingUrl" };
		}
		case "stdio": {
			const words = parseCommandLine(draft.command);
			if (words === undefined) return { kind: "missing", key: "missingCommand" };
			const folder = draft.folder.trim();
			if (folder !== "" && !folder.startsWith("/")) return { kind: "missing", key: "badFolder" };
			// A full path, the brand's value (the server checks it against its schema).
			const at = folder === "" ? {} : { folder: folder as FolderPath };
			return { kind: "ready", transport: { kind: "stdio", command: words.command, args: [...words.args], ...at } };
		}
	}
}

/** Whether `a` and `b` reach a server the same way, field by field. */
export function sameTransport(a: McpTransport, b: McpTransport): boolean {
	switch (a.kind) {
		case "http":
			return b.kind === "http" && a.url === b.url;
		case "stdio":
			return (
				b.kind === "stdio" &&
				a.command === b.command &&
				a.folder === b.folder &&
				a.args.length === b.args.length &&
				a.args.every((arg, at) => arg === b.args[at])
			);
	}
}

/**
 * The name `transport` suggests: the address's host; the last part of the command's first argument that is no option
 * (the package or script a runner starts), else the program's own name.
 */
export function nameOf(transport: McpTransport): string {
	switch (transport.kind) {
		case "http":
			return new URL(transport.url).hostname;
		case "stdio": {
			const named = transport.args.find((arg) => !arg.startsWith("-")) ?? transport.command;
			return (
				named
					.split("/")
					.filter((part) => part !== "")
					.at(-1) ?? named
			);
		}
	}
}
