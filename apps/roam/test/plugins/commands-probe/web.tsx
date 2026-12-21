// The commands probe's page facet: its commands declared, Anna's changes as the key rules (changed by
// `seen.setRules`), a command menu and a key log
// recording into `seen`, and the probe as the page's root (`?probe=session|panes|notes`, `&kiosk` for the switch).

import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { command, useRegistry } from "@earendil-works/pi-roam/v1/web";
import { CommandMenu, KeyLog, KeyRules, type KeyRulesValue, PageRoot } from "@earendil-works/pi-roam/v1/web/kit";
import { ANNA, COMMANDS } from "./commands.ts";
import { CommandsProbe, type Shows, seen } from "./probe.tsx";

export default defineFacet((host, self) => {
	for (const each of COMMANDS) command(self, each);
	contribute(host, "roam-test-commands-probe.rules", (own) => {
		const rules = own.writable<KeyRulesValue>(ANNA);
		seen.setRules = (next) => rules.set(next);
		own.contribute(KeyRules, rules);
	});
	self.contribute(CommandMenu, {
		open: (page) => {
			seen.pages.push(page);
		},
		failed: (command, error) => {
			seen.failures.push(`${command}: ${error instanceof Error ? error.message : String(error)}`);
		},
	});
	self.contribute(KeyLog, (_event, decision) => {
		seen.decisions.push(decision);
	});
	self.contribute(PageRoot, Root);
});

/** The probe the address names, once the rules are there. */
function Root() {
	const rules = useRegistry(KeyRules);
	const query = new URLSearchParams(location.search);
	const asked = query.get("probe");
	const shows: Shows = asked === "panes" || asked === "notes" ? asked : "session";
	return (
		<main data-commands-probe={rules === undefined ? "loading" : "ready"}>
			{rules === undefined ? null : <CommandsProbe shows={shows} kiosk={query.has("kiosk")} />}
		</main>
	);
}
