// The key changes in effect on the page (target §21, "Commands and keys"): the commands plugin's contribution to the
// base's `KeyRules`, the device policy's and the Pi's `keybindings.json` (`PiKeys`, from the server) and the person's
// preference `pi.commands.keys`, each per command id. All are followed live while the page runs; the base applies them
// layer by layer (the plugins' defaults, the device policy's, the Pi's, the person's). Until they first answer, none:
// the defaults alone. A side that didn't change keeps its map, so a change of one never rebuilds the others.

import { contribute, type FacetHost, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { MyPreferences, readPreferenceValue } from "@earendil-works/pi-roam/v1/preferences";
import { type KeyChange, KeyRules, type KeyRulesValue } from "@earendil-works/pi-roam/v1/web/kit";
import { Keys, PiKeys, type StoredChanges } from "./own.ts";
import { commandsPlugin } from "./plugin.ts";

/** Contributes the changes in effect to `KeyRules` from `host`'s page facet. */
export function contributeKeyRules(host: FacetHost<PiRoamPrincipal>): void {
	contribute(host, commandsPlugin.id("key-rules"), (self) => {
		const rules = self.writable<KeyRulesValue>(NO_RULES);
		self.contribute(KeyRules, rules);
		self.onLive(async (ctx) => {
			// Both held at once: the Pi's file in the page's first wave, not in one of its own after the person's.
			const [mine, file] = await Promise.all([ctx.get(MyPreferences, { key: Keys.name }), ctx.get(PiKeys, {})]);
			const person = await mine.current.watch(ctx);
			const pi = await file.keys.watch(ctx);
			const admin = await file.admin.watch(ctx);
			ctx.abortSignal?.throwIfAborted();
			let now: KeyRulesValue = {
				admin: changesOf(admin.value),
				pi: changesOf(pi.value),
				person: changesOf(readPreferenceValue(Keys, person.value)),
			};
			rules.set(now);
			person.start(async (call) => {
				if (call.kind !== "value") return;
				now = { ...now, person: changesOf(readPreferenceValue(Keys, call.value)) };
				rules.set(now);
			});
			pi.start(async (call) => {
				if (call.kind !== "value") return;
				now = { ...now, pi: changesOf(call.value) };
				rules.set(now);
			});
			admin.start(async (call) => {
				if (call.kind !== "value") return;
				now = { ...now, admin: changesOf(call.value) };
				rules.set(now);
			});
			const end = await Promise.race([person.closed, pi.closed, admin.closed]);
			if (end.kind === "failed" || end.kind === "listener_error") throw end.error;
		});
	});
}

/** No changes: the plugins' defaults alone. */
const NO_RULES: KeyRulesValue = { admin: new Map(), pi: new Map(), person: new Map() };

/** `changes` by command id, as `KeyRules` takes them. */
function changesOf(changes: StoredChanges): ReadonlyMap<string, KeyChange> {
	return new Map(Object.entries(changes));
}
