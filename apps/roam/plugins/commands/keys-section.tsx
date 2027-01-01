// The keys editor's place (target §21, "Commands and keys"): a section of the person's own modal route of its own,
// Keyboard shortcuts under "Your preferences" (`preferenceSection`, `?modal=pi.chrome.me/keys`), the editor drawn in its
// pane. Its own segment, after the section's name, is a command shown alone (`?modal=pi.chrome.me/keys/<command>`): the
// command menu's "Change keys…" opens the settings there (a step over the page shown), and Show all takes the segment
// away in place, as every change inside the modal route is.

import { type RouteShape, useHostedRoute } from "@earendil-works/pi-roam/v1/web";
import { type MeAddress, MeModalRoute } from "@earendil-works/pi-roam/v1/web/chrome";
import { openModalRoute } from "@earendil-works/pi-roam/v1/web/kit";
import type { PreferenceSectionProps } from "@earendil-works/pi-roam/v1/web/preferences";
import { KeysEditor } from "./keys-editor.tsx";

/** The section's name: its segment in the address. */
export const KEYS_SECTION = "keys";

/** What the section shows: every command, or one command alone. */
type KeysRoute = { readonly kind: "all" } | { readonly kind: "command"; readonly command: string };

/** The section's own segments: none for every command, else the command shown alone. */
const keysRoute: RouteShape<KeysRoute> = {
	// A segment read back from the address (a trust boundary): any one text names a command; a command no plugin
	// declares shows no row, and Show all goes back.
	parse: ([command, ...rest]) =>
		command === undefined
			? { value: ALL, inner: [] }
			: rest.length > 0
				? undefined
				: { value: { kind: "command", command }, inner: [] },
	format: (value) => (value.kind === "all" ? [] : [value.command]),
};

const ALL: KeysRoute = { kind: "all" };

/** The section's pane: the keys editor, for every command or the one its segment names. */
export function KeysSection({ piece, onPiece }: PreferenceSectionProps) {
	const route = useHostedRoute(keysRoute, piece, onPiece);
	const shown = route.value;
	return (
		<KeysEditor
			key={shown.kind === "command" ? shown.command : ""}
			onShowAll={() => route.replace(ALL)}
			only={shown.kind === "command" ? shown.command : undefined}
		/>
	);
}

/**
 * Opens the person's settings at Keyboard shortcuts, showing command `command` alone (the menu's "Change keys…"), by the
 * chrome's `address`.
 */
export function openKeysFor(command: string, address: MeAddress): void {
	openModalRoute(MeModalRoute, [
		...address.format({ kind: "section", name: KEYS_SECTION }),
		...keysRoute.format({ kind: "command", command }),
	]);
}
