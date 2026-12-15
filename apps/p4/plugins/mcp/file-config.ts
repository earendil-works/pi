// Checks the `mcp.json` files a session's worker reads: the machine's (`~/.config/pi/mcp.json`) and the project's. Both are
// untrusted (whoever can write the machine's files wrote them, and the agents can edit them), so they may only reach
// what the agents already reach from where they work: stdio servers, run with the machine's own environment, and
// servers by URL, whose requests leave from the location's machine and whose sign-in is the MCP files thing's, by the
// entry's name and its URL (`serverKey`). Refused: credentials, also in an address (a file does not choose where a
// credential goes; an address's own are never repeated), placement, and `${NAME}` except as an environment value naming
// its own variable (left out: the program inherits it), since Pi expands no variables.
//
// The project's file may turn a server of the machine's file on or off; it never redefines one. Two servers whose names
// would give the same tool names (`a-b`, `a_b`) are refused after the first. Pure: the worker's loads read the files,
// this checks their text.

import { isMcpServerOverride, STATELESS_PROTOCOL_VERSION, validateMcpServerConfig } from "@earendil-works/p4/v1/worker";

/**
 * How a file's server is reached: a program started at the location (`stdio`: the program and its arguments, run
 * directly without a shell; variables added to the machine's environment, as written, none expanded; where it runs,
 * relative to the location's folder or a full path, `undefined`: the location's folder), or an address its requests go
 * to from the location's machine (`http`).
 */
export type FileTransport =
	| {
			readonly kind: "stdio";
			readonly command: string;
			readonly args: readonly string[];
			readonly env: Readonly<Record<string, string>>;
			readonly cwd: string | undefined;
	  }
	| { readonly kind: "http"; readonly url: string };

/** A server a file gives, checked (see the file's head). */
export type FileServer = {
	/** Its name in the file: tool names start with it, and it is the alias of its key (`serverKey`). */
	readonly name: string;
	/** How it is reached. */
	readonly transport: FileTransport;
	/** What the file says of it (`""`: nothing). */
	readonly description: string;
	/** How long a request may take, in milliseconds (`undefined`: the client's default). */
	readonly timeoutMs: number | undefined;
	/** How the protocol is picked: `auto`, or the stateless revision only. */
	readonly protocol: "auto" | typeof STATELESS_PROTOCOL_VERSION;
	/** Whether it runs: `enabled` in its file, turned on or off by the project's file for a server of the machine's. */
	readonly enabled: boolean;
};

/** An entry of a file left out, and why (English: what a person expands, and what the agents read). */
export type FileProblem = { readonly server: string | undefined; readonly reason: string };

/** What a file gives: its servers (in the file's order, disabled ones too), and the entries it refused. */
export type FileConfig = { readonly servers: readonly FileServer[]; readonly problems: readonly FileProblem[] };

/** What the project's file gives: its own servers, the switches it sets on the machine's, and the entries it refused. */
export type ProjectConfig = FileConfig & { readonly enabled: ReadonlyMap<string, boolean> };

/** The servers that run at a location, and every entry refused there, from both files. */
export type LocationConfig = { readonly servers: readonly FileServer[]; readonly problems: readonly FileProblem[] };

/** What the machine's file `text` gives (see the file's head); `""` (an empty file) gives nothing. */
export function parseMachineFile(text: string): FileConfig {
	const entries = entriesOf(text);
	if (entries.kind === "invalid") return { servers: [], problems: [{ server: undefined, reason: entries.reason }] };
	const servers: FileServer[] = [];
	const problems: FileProblem[] = [];
	for (const [name, raw] of entries.entries) {
		const entry = serverOf(name, raw);
		if (entry.kind === "invalid") problems.push({ server: name, reason: entry.reason });
		else if (!sharesNames(name, servers, problems)) servers.push(entry.server);
	}
	return { servers, problems };
}

/**
 * What the project's file `text` gives, beside the machine's servers `machine` (see the file's head): an entry without
 * `command`, `url` or `type` sets only `enabled` of the machine's server of its name; one naming a machine's server
 * otherwise is refused.
 */
export function parseProjectFile(text: string, machine: readonly FileServer[]): ProjectConfig {
	const entries = entriesOf(text);
	if (entries.kind === "invalid") {
		return { servers: [], enabled: new Map(), problems: [{ server: undefined, reason: entries.reason }] };
	}
	const defined = new Set(machine.map((server) => server.name));
	const servers: FileServer[] = [];
	const enabled = new Map<string, boolean>();
	const problems: FileProblem[] = [];
	for (const [name, raw] of entries.entries) {
		const refused = (reason: string) => problems.push({ server: name, reason });
		if (isObject(raw) && isMcpServerOverride(raw)) {
			if (!defined.has(name)) refused(`needs "command", or a server of the machine's mcp.json to turn on or off`);
			else if (Object.keys(raw).some((key) => key !== "enabled"))
				refused(`an entry without "command" sets only "enabled"`);
			else if (raw.enabled !== undefined && typeof raw.enabled !== "boolean") refused("enabled must be a boolean");
			else if (typeof raw.enabled === "boolean") enabled.set(name, raw.enabled);
			continue;
		}
		if (defined.has(name)) {
			refused(`the machine's mcp.json defines "${name}"; the project's can only turn it on or off ("enabled")`);
			continue;
		}
		const entry = serverOf(name, raw);
		if (entry.kind === "invalid") refused(entry.reason);
		else if (!sharesNames(name, [...machine, ...servers], problems)) servers.push(entry.server);
	}
	return { servers, enabled, problems };
}

/**
 * The servers that run at a location: the machine's, each turned on or off by the project's file where it says so,
 * then the project's own; those not enabled left out. `project` is `undefined` while its file is not read (its switch
 * off, or no project file).
 */
export function locationConfig(machine: FileConfig | undefined, project: ProjectConfig | undefined): LocationConfig {
	const servers: FileServer[] = [];
	for (const server of machine?.servers ?? []) {
		const enabled = project?.enabled.get(server.name) ?? server.enabled;
		if (enabled) servers.push(enabled === server.enabled ? server : { ...server, enabled });
	}
	for (const server of project?.servers ?? []) if (server.enabled) servers.push(server);
	return { servers, problems: [...(machine?.problems ?? []), ...(project?.problems ?? [])] };
}

/** Whether `a` and `b` reach the same server the same way, field by field (a change restarts it). */
export function sameServer(a: FileServer, b: FileServer): boolean {
	return (
		a.name === b.name &&
		a.timeoutMs === b.timeoutMs &&
		a.protocol === b.protocol &&
		a.description === b.description &&
		sameTransport(a.transport, b.transport)
	);
}

/** Whether two transports are the same, field by field. */
function sameTransport(a: FileTransport, b: FileTransport): boolean {
	switch (a.kind) {
		case "http":
			return b.kind === "http" && a.url === b.url;
		case "stdio":
			return (
				b.kind === "stdio" &&
				a.command === b.command &&
				a.cwd === b.cwd &&
				a.args.length === b.args.length &&
				a.args.every((arg, at) => arg === b.args[at]) &&
				sameRecord(a.env, b.env)
			);
	}
}

/** The `mcpServers` entries of a file's text, or why it can't be read. */
function entriesOf(
	text: string,
):
	| { readonly kind: "entries"; readonly entries: [string, unknown][] }
	| { readonly kind: "invalid"; readonly reason: string } {
	// An editor's byte-order mark is no JSON.
	const json = text.replace(/^\uFEFF/, "");
	if (json.trim() === "") return { kind: "entries", entries: [] };
	let parsed: unknown;
	try {
		parsed = JSON.parse(json);
	} catch (error) {
		return { kind: "invalid", reason: `not JSON: ${error instanceof Error ? error.message : String(error)}` };
	}
	if (!isObject(parsed) || (parsed.mcpServers !== undefined && !isObject(parsed.mcpServers))) {
		return { kind: "invalid", reason: 'expected an object with an "mcpServers" object' };
	}
	return { kind: "entries", entries: Object.entries(parsed.mcpServers ?? {}) };
}

/** Why a file names no credential. */
const CREDENTIALS = "a file doesn't choose where a credential goes; sign in from the mcp.json settings instead";

/** Fields a file may not set, and why. */
const REFUSED_FIELDS: readonly (readonly [string, string])[] = [
	["auth", CREDENTIALS],
	["oauth", CREDENTIALS],
	["headers", CREDENTIALS],
	["runOn", "a server of an mcp.json file runs where the agents work"],
	["shared", "a server of an mcp.json file runs for its session alone"],
];

/** One entry checked (see the file's head), or why it is refused. */
function serverOf(
	name: string,
	raw: unknown,
): { readonly kind: "server"; readonly server: FileServer } | { readonly kind: "invalid"; readonly reason: string } {
	const result = validateMcpServerConfig(name, raw);
	if (result.kind === "invalid") return invalid(result.error);
	const config = result.config;
	for (const [field, why] of REFUSED_FIELDS)
		if (config[field] !== undefined) return invalid(`"${field}" is refused: ${why}`);
	const transport = result.kind === "http" ? httpOf(result.config.url) : stdioOf(result.config);
	if (transport.kind === "invalid") return transport;
	return {
		kind: "server",
		server: {
			name,
			transport: transport.transport,
			description: config.description?.trim() ?? "",
			timeoutMs: config.timeout === undefined ? undefined : Math.round(config.timeout * 1000),
			protocol: config.protocol === STATELESS_PROTOCOL_VERSION ? STATELESS_PROTOCOL_VERSION : "auto",
			enabled: config.enabled ?? true,
		},
	};
}

/** A refusal saying `reason`. */
function invalid(reason: string): { readonly kind: "invalid"; readonly reason: string } {
	return { kind: "invalid", reason };
}

/** What `transportOf` answers: a transport, or why it is refused. */
type Checked = { readonly kind: "transport"; readonly transport: FileTransport } | ReturnType<typeof invalid>;

/**
 * An entry's address, checked (pi-mcp checked that it is an `http` or `https` URL): one carrying credentials
 * (`user:password@`) is refused without saying them, as it would be shown and reported.
 */
function httpOf(url: string): Checked {
	const parsed = new URL(url);
	if (parsed.username !== "" || parsed.password !== "") {
		return invalid(`the address carries credentials (user@ or user:password@): ${CREDENTIALS}`);
	}
	// Not repeated: an address may carry a key in its query.
	if (VARIABLE.test(url)) return invalid(`${UNEXPANDED} (in the address)`);
	return { kind: "transport", transport: { kind: "http", url } };
}

/** An entry's program, checked. */
function stdioOf(config: StdioConfig): Checked {
	const args = config.args ?? [];
	for (const word of [config.command, ...args, ...(config.cwd === undefined ? [] : [config.cwd])]) {
		if (VARIABLE.test(word)) return invalid(`${UNEXPANDED} (in "${word}")`);
	}
	const env: Record<string, string> = {};
	for (const [variable, value] of Object.entries(config.env ?? {})) {
		// Its own variable: the program inherits it from the machine, as an expansion there would give it.
		if (value === `\${${variable}}`) continue;
		if (VARIABLE.test(value)) return invalid(`${UNEXPANDED} (env ${variable})`);
		env[variable] = value;
	}
	return { kind: "transport", transport: { kind: "stdio", command: config.command, args, env, cwd: config.cwd } };
}

/** A stdio entry as pi-mcp checked it. */
type StdioConfig = Extract<ReturnType<typeof validateMcpServerConfig>, { kind: "stdio" }>["config"];

/** A variable reference, `${NAME}`. */
const VARIABLE = /\$\{[^}]*\}/;

/** Why a reference is refused. */
const UNEXPANDED = `Pi expands no variables in mcp.json files; set the variable on the machine and write "NAME": "\${NAME}" under env, or write the value`;

/**
 * Whether `name` would share its tool names with a server of `servers` (names equal but for what isn't a letter or a
 * digit); if so, the problem is added to `problems`.
 */
function sharesNames(name: string, servers: readonly FileServer[], problems: FileProblem[]): boolean {
	const other = servers.find((server) => namesAlike(server.name, name));
	if (other === undefined) return false;
	problems.push({ server: name, reason: `its tools would be named like those of "${other.name}"` });
	return true;
}

/** Whether two server names give the same tool names: equal once every run of other characters is one `_`. */
function namesAlike(a: string, b: string): boolean {
	return a.replace(/[^A-Za-z0-9]+/g, "_") === b.replace(/[^A-Za-z0-9]+/g, "_");
}

/** Whether two variable records hold the same entries. */
function sameRecord(a: Readonly<Record<string, string>>, b: Readonly<Record<string, string>>): boolean {
	const keys = Object.keys(a);
	return keys.length === Object.keys(b).length && keys.every((key) => Object.hasOwn(b, key) && a[key] === b[key]);
}

/** Whether `value`, parsed JSON, is an object (trust boundary: a file's text). */
function isObject(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}
