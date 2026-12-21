// The key log (target §21, "Commands and keys"; the brief's troubleshooting): while it is switched on
// (`pi.commands.log-keys`), the commands plugin's contribution to the base's `KeyLog`, which the dispatcher tells every
// press's decision, logs one line per press to the page's console: the key, the commands bound to it, the scopes walked,
// which handler ran, or why the key went on; for a press in a sensitive field (a password's, a one-time code's) only
// that it was one. Agents read it through the page's logs, so the lines are English. The switch is an attribute on the
// document's root: it holds for the page, survives a reload of this plugin, and needs no state of the module. While it
// is off the plugin contributes nothing (`undefined`), so the dispatcher builds no press's details for it.

import { contribute, type FacetHost, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { type KeyDecision, KeyLog, type KeyLogValue } from "@earendil-works/pi-roam/v1/web/kit";
import { commandsPlugin } from "./plugin.ts";

/** The attribute saying the log is on. */
const ATTRIBUTE = "data-commands-log-keys";

/** Switches the log on or off, saying so in the console. */
export function toggleKeyLog(): void {
	const root = document.documentElement;
	const on = !root.hasAttribute(ATTRIBUTE);
	root.toggleAttribute(ATTRIBUTE, on);
	console.info(`[keys] logging key presses ${on ? "on" : "off"}`);
}

/** Contributes the log to `KeyLog` from `host`'s page facet while the switch is on, following it as it flips. */
export function contributeKeyLog(host: FacetHost<PiRoamPrincipal>): void {
	contribute(host, commandsPlugin.id("key-log"), (self) => {
		const log = self.writable<KeyLogValue | undefined>(current());
		self.contribute(KeyLog, log);
		self.open(
			async () => {
				const switched = new MutationObserver(() => log.set(current()));
				switched.observe(document.documentElement, { attributes: true, attributeFilter: [ATTRIBUTE] });
				// A flip between the writable's start and the observer's.
				log.set(current());
				return switched;
			},
			(switched) => switched.disconnect(),
		);
	});
}

/** The log while the switch is on, else none. */
function current(): KeyLogValue | undefined {
	return document.documentElement.hasAttribute(ATTRIBUTE) ? logKey : undefined;
}

/** `KeyLog`'s value while the log is on: logs `decision`, nothing of the key for a press in a sensitive field. */
function logKey(event: KeyboardEvent, decision: KeyDecision): void {
	console.info(`[keys] ${isSensitive(event.target) ? SENSITIVE : lineOf(event, decision)}`);
}

/** The line of a press in a sensitive field: its key would be a character of a secret. */
const SENSITIVE = "a key in a sensitive field";

/**
 * A field whose keys are a secret's characters: a password field, one a browser fills with a password or a one-time
 * code (`autocomplete`), or any element marked `data-sensitive`, also around the target.
 */
const SENSITIVE_FIELD =
	'input[type="password" i], [autocomplete~="current-password"], [autocomplete~="new-password"], [autocomplete~="one-time-code"], [data-sensitive]';

/** Whether a press's target is in a sensitive field; the event's target is any node of the page. */
function isSensitive(target: EventTarget | null): boolean {
	return target instanceof Element && target.closest(SENSITIVE_FIELD) !== null;
}

/** One press's line (see the file's head). */
export function lineOf(event: KeyboardEvent, decision: KeyDecision): string {
	switch (decision.kind) {
		case "left":
			return `${event.key}: went on, ${LEFT[decision.why]}`;
		case "went-on": {
			const { press } = decision;
			return `${press.key}: went on, ${WENT_ON[decision.why]}${bound(press.bound)}${walk(press.walked)}${refused(press.refused)}`;
		}
		case "run":
			return `${decision.press.key}: ran ${decision.bound.command} in ${decision.scope.name}${walk(decision.press.walked)}`;
		case "pending":
			return `${decision.press.key}: waiting for the next key${bound(decision.pending.chords.map(({ bound }) => bound.command))}`;
		case "repeat-ignored":
			return `${decision.press.key}: a held key's repeat, ${decision.command} doesn't repeat`;
		case "cancelled":
			return `${event.key}: the waiting first step cancelled`;
	}
}

/** Why a key was left alone at the first step. */
const LEFT: Record<Extract<KeyDecision, { kind: "left" }>["why"], string> = {
	element: "handled by an element",
	"input-method": "an input method's",
	modifier: "a modifier alone",
	frame: "the focus is in a frame",
	field: "a plain key in a text field",
};

/** Why a key read went on. */
const WENT_ON: Record<Extract<KeyDecision, { kind: "went-on" }>["why"], string> = {
	unbound: "nothing bound",
	nobody: "nobody on the walk handles it",
	kept: "a control key, kept by the view (a terminal)",
	args: "a binding's args refused",
};

function bound(commands: readonly string[]): string {
	return commands.length === 0 ? "" : `; bound: ${commands.join(", ")}`;
}

function walk(scopes: readonly string[]): string {
	return scopes.length === 0 ? "" : `; walked: ${scopes.join(" > ")}`;
}

function refused(
	refusals: readonly { readonly command: string; readonly key: string; readonly reason: string }[],
): string {
	return refusals.length === 0
		? ""
		: `; args refused: ${refusals.map(({ command, reason }) => `${command} (${reason})`).join(", ")}`;
}
