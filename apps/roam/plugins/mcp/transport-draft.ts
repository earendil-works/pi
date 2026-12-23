// How an MCP server is reached as a person types it (`TransportDraft`) and as the kind takes it (`McpTransport`).

import { isFullPath, lastName } from "@earendil-works/pi-roam/v1";
import { formatCommandLine, parseCommandLine } from "./command-line.ts";
import type { McpOAuthClient, McpTransport, McpTransportInput } from "./contract.ts";
import { type Service, serviceOf, wrongProtocol } from "./services.ts";

/**
 * How a server is reached, as the fields hold it; for a web address whether it signs in with the person's own app
 * (`own`: as picked; a service that takes no other client always does, `ownApp`), and that app's client ID and return
 * port.
 */
export type TransportDraft = {
	readonly kind: McpTransport["kind"];
	readonly url: string;
	readonly own: boolean;
	readonly clientId: string;
	readonly port: string;
	readonly command: string;
	readonly folder: string;
};

/** Nothing typed yet: a web address, signed in to as Pi. */
export const NO_DRAFT: TransportDraft = {
	kind: "http",
	url: "",
	own: false,
	clientId: "",
	port: "",
	command: "",
	folder: "",
};

/** `transport` as the fields show it. */
export function draftOf(transport: McpTransportInput): TransportDraft {
	switch (transport.kind) {
		case "http":
			return {
				...NO_DRAFT,
				url: transport.url,
				own: transport.oauth !== undefined,
				clientId: transport.oauth?.clientId ?? "",
				port: transport.oauth?.callbackPort?.toString() ?? "",
			};
		case "stdio":
			return {
				...NO_DRAFT,
				kind: "stdio",
				command: formatCommandLine(transport),
				folder: transport.folder ?? "",
			};
	}
}

/** The service `draft`'s web address is, where it signs in only an app registered beforehand (`services.ts`). */
export function serviceOfDraft(draft: TransportDraft): Service | undefined {
	return draft.kind === "http" ? serviceOf(draft.url.trim()) : undefined;
}

/** Whether `draft` signs in with the person's own app: picked, or the only way its service takes. */
export function ownApp(draft: TransportDraft): boolean {
	return draft.kind === "http" && (draft.own || serviceOfDraft(draft) !== undefined);
}

/** `draft` at address `url`, for another service: the app named goes with the one before. */
export function atOtherService(draft: TransportDraft, url: string): TransportDraft {
	return { ...draft, kind: "http", url, own: false, clientId: "", port: "" };
}

/** What the fields give: a transport, or the message key saying what is missing. */
export type Checked =
	| { readonly kind: "ready"; readonly transport: McpTransportInput }
	| {
			readonly kind: "missing";
			readonly key:
				| "missingUrl"
				| "needsHttps"
				| "missingClientId"
				| "badReturnPort"
				| "missingCommand"
				| "badFolder";
	  };

/** The transport `draft` gives, or what is missing (see `Checked`). */
export function checkedTransport(draft: TransportDraft): Checked {
	switch (draft.kind) {
		case "http": {
			const url = draft.url.trim();
			if (!/^https?:\/\/\S+$/.test(url) || !URL.canParse(url)) return { kind: "missing", key: "missingUrl" };
			if (wrongProtocol(url)) return { kind: "missing", key: "needsHttps" };
			if (!ownApp(draft)) return { kind: "ready", transport: { kind: "http", url } };
			const clientId = draft.clientId.trim();
			if (!/^[\x21-\x7e]+$/.test(clientId)) return { kind: "missing", key: "missingClientId" };
			const port = portOf(draft.port);
			if (port === "bad") return { kind: "missing", key: "badReturnPort" };
			const oauth: McpOAuthClient = { clientId, ...(port === undefined ? {} : { callbackPort: port }) };
			return { kind: "ready", transport: { kind: "http", url, oauth } };
		}
		case "stdio": {
			const words = parseCommandLine(draft.command);
			if (words === undefined) return { kind: "missing", key: "missingCommand" };
			// As typed, every character: a name may end in a space (`C:\会議　`); empty is none.
			const { folder } = draft;
			if (folder !== "" && !isFullPath(folder)) return { kind: "missing", key: "badFolder" };
			// A full path as typed: the server places it on This device.
			const at = folder === "" ? {} : { folder };
			return { kind: "ready", transport: { kind: "stdio", command: words.command, args: [...words.args], ...at } };
		}
	}
}

/** The return port `text` names; `undefined` for none (any free one), `"bad"` for no port. */
function portOf(text: string): number | undefined | "bad" {
	const typed = text.trim();
	if (typed === "") return undefined;
	const port = /^\d{1,5}$/.test(typed) ? Number(typed) : 0;
	return port >= 1 && port <= 65_535 ? port : "bad";
}

/**
 * The return address to register with the person's own app, for the return port as typed: with its port (`exact`), or
 * without one while none (or no port yet) is typed, as pi-mcp's sign-in then adds a free one.
 */
export function returnAddressOf(text: string): { readonly address: string; readonly exact: boolean } {
	const port = portOf(text);
	return typeof port === "number"
		? { address: `http://127.0.0.1:${port}/callback`, exact: true }
		: { address: "http://127.0.0.1/callback", exact: false };
}

/**
 * The name `transport` suggests (what tool names start with: `mcp__<name>__<tool>`): the service's own, else the
 * address's host's first word (`mcp.`, `www.` and `api.` left out: `radius` for `radius.pi.dev`, `acme` for
 * `mcp.acme.dev`; an IP address or a one-word host whole); the last part of the command's first argument that is no
 * option (the package or script a runner starts), else the program's own name.
 */
export function nameOf(transport: McpTransportInput): string {
	switch (transport.kind) {
		case "http": {
			const service = serviceOf(transport.url);
			if (service !== undefined) return service.name;
			const host = new URL(transport.url).hostname;
			if (/^[0-9.]+$/.test(host) || host.startsWith("[")) return host;
			const words = host.split(".");
			const first = words.length > 2 && GENERIC.has(words[0]!) ? words[1] : words[0];
			return first ?? host;
		}
		case "stdio": {
			const named = transport.args.find((arg) => !arg.startsWith("-")) ?? transport.command;
			return lastName(named) || named;
		}
	}
}

/** A host's first words that say nothing of the server. */
const GENERIC = new Set(["mcp", "www", "api"]);
