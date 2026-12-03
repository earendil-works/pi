// The relay stand-in's configuration: `<data directory>/relay-stand-in.json`, which the owner writes by hand (a trust
// boundary, checked here). Part of the relay stand-in (`server.ts` says what it is for).

import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { checkValue, obj, opt, type Static, str } from "@earendil-works/p3/v1";

/** An exact origin: what Chord accepts as a relayed request's origin and framer. */
const ORIGIN = "^https?://[^/\\s]+$";

/** The configuration: the gateway, the server's id there, the owner's bearer token, the Pi's name, the shell's origin. */
export const RelayConfig = obj({
	gateway: str({ pattern: ORIGIN }),
	serverId: str({ pattern: "^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$" }),
	token: str({ min: 1 }),
	name: opt(str({ min: 1, max: 200 })),
	shell: str({ pattern: ORIGIN }),
});

/** The relay stand-in's configuration (see `RelayConfig`). */
export type RelayConfig = Static<typeof RelayConfig>;

/** What reading the file found: none, a configuration, or a file that is none (why). */
export type ConfigRead =
	| { readonly kind: "none"; readonly path: string }
	| { readonly kind: "config"; readonly config: RelayConfig }
	| { readonly kind: "invalid"; readonly path: string; readonly reason: string };

/** The file's name in the data directory. */
export const CONFIG_FILE = "relay-stand-in.json";

/** Reads `<dataDir>/relay-stand-in.json`. */
export async function readConfig(dataDir: string): Promise<ConfigRead> {
	const path = join(dataDir, CONFIG_FILE);
	let text: string;
	try {
		text = await readFile(path, "utf8");
	} catch (error) {
		// A trust boundary: a Node error's code.
		if (error instanceof Error && "code" in error && error.code === "ENOENT") return { kind: "none", path };
		throw error;
	}
	let value: unknown;
	try {
		value = JSON.parse(text);
	} catch (error) {
		return { kind: "invalid", path, reason: String(error) };
	}
	const reason = checkValue(RelayConfig, value);
	// Checked just above.
	return reason === undefined ? { kind: "config", config: value as RelayConfig } : { kind: "invalid", path, reason };
}
