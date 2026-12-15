// The Pi's `keybindings.json` on page stand-ins (the commands plugin holds it on every page): `PiKeys` served with
// changes the test gives and sets live (no file, no changes, by default), as the commands plugin's server serves them
// to every person.

import { allow, constant, deny } from "@earendil-works/p4/v1";
import { PiKeys, type StoredChanges } from "@earendil-works/p4/v1/commands";
import { type StandIn, type StandInValue, standInValue } from "@earendil-works/p4/v1/testing/page";

/** `PiKeys` with `changes`, and their source a test sets (`keys.set(…)`). */
export function piKeysStandIn(changes: StoredChanges = {}): StandIn & { readonly keys: StandInValue<StoredChanges> } {
	const keys = standInValue<StoredChanges>(changes);
	return {
		keys,
		serve: (host) =>
			host.serve(PiKeys, (_params, _principal, _admitted, self) => ({ keys: keys.watch(self) }), {
				admit: (_params, principal) =>
					constant(principal.kind === "person" ? allow({ person: principal.person }) : NOT_PERSON),
			}),
	};
}

const NOT_PERSON = deny("commands: only a person has keys");
