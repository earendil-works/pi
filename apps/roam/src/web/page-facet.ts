// The base's page facet: the registries every page has, and the listener that follows a plain click on a link to an
// address of the page's own in place.

import { type ConnectionState, contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { Components, LinkBase, PageConnection } from "@earendil-works/pi-roam/v1/web";
import {
	CommandMenu,
	Commands,
	type KeyChange,
	KeyLog,
	KeyRules,
	type KeyRulesValue,
	PageRoot,
} from "@earendil-works/pi-roam/v1/web/kit";
import { composeCommands } from "../api/v1/web/commands.ts";
import { dispatchKeys } from "../api/v1/web/key-dispatch.ts";
import { followLinks } from "../api/v1/web/links.ts";
import { composedComponents } from "./components.ts";

/**
 * The page's connection as its facet reads it: the state now (kept from the first report on: the facet's object may go
 * live after it), and where its later reports go once the object is live.
 */
export type ConnectionFeed = {
	readonly now: () => ConnectionState;
	readonly follow: (set: (state: ConnectionState) => void) => void;
};

/**
 * The base's page facet: `PageRoot` (the first by plugin name; a second is reported), `Components` (each component's
 * declared override, else its first contribution by plugin name: `components.ts`), `PageConnection`, which it
 * contributes itself from `connection`, `LinkBase` (the first base given: the host bridge's in a framing host),
 * `Commands` (every declaration by id, a second reported), and `KeyRules`, `CommandMenu` and `KeyLog` (each the first
 * contribution, the commands plugin's). It follows the links to the page's own addresses (`followLinks`, through
 * `/v1/web`: the plugins' history owner) and dispatches the page's key presses (`dispatchKeys`) for its life, reading
 * the link base at each click and the registries at each press.
 */
export function pageFacet(connection: ConnectionFeed) {
	return defineFacet((host) => {
		host.serve(PageRoot, {
			compose: ([first, ...others], { report }) => {
				for (const other of others) {
					report({ message: "a second page root is contributed", plugins: [first!.plugin, other.plugin] });
				}
				return first?.value;
			},
		});
		host.serve(Components, { compose: (table, { report }) => composedComponents(table, report) });
		host.serve(PageConnection, { compose: ([first]) => first?.value ?? "connecting" });
		contribute(host, "pi.page-connection", (self) => {
			const state = self.writable(connection.now());
			connection.follow((next) => state.set(next));
			self.contribute(PageConnection, state);
		});
		host.serve(LinkBase, { compose: (table) => table.find((entry) => entry.value !== null)?.value ?? null });
		host.serve(Commands, { compose: (table, { report }) => composeCommands(table, report) });
		host.serve(KeyRules, {
			compose: ([first]) => first?.value,
			// Version 1's rules had no device policy's layer.
			accepts: { 1: { contribution: (old: Omit<KeyRulesValue, "admin">) => ({ ...old, admin: NO_CHANGES }) } },
		});
		host.serve(CommandMenu, { compose: ([first]) => first?.value });
		host.serve(KeyLog, { compose: (table) => table.find((entry) => entry.value !== undefined)?.value });
		contribute(host, "pi.command-keys", (self) => {
			const commands = self.registry(Commands);
			const rules = self.registry(KeyRules);
			const menu = self.registry(CommandMenu);
			const log = self.registry(KeyLog);
			self.open(
				async () =>
					dispatchKeys(window, {
						commands: () => commands.value,
						rules: () => rules.value,
						menu: () => menu.value,
						log: () => log.value,
					}),
				(stop) => stop(),
			);
		});
		contribute(host, "pi.follow-links", (self) => {
			const base = self.registry(LinkBase);
			self.open(
				async () => followLinks(() => base.value),
				(stop) => stop(),
			);
		});
	});
}

/** No key changes (a version 1 contribution's device policy's layer). */
const NO_CHANGES: ReadonlyMap<string, KeyChange> = new Map();
