// A key drawn as key caps for people (target §21, "Commands and keys"): Elanor's `KeyboardShortcut`, one
// `KeyboardKey` per step as this device writes it (`keyLabel`: "⇧⌘T" on a Mac, "Ctrl+Shift+T" elsewhere).

import { KeyboardKey, KeyboardShortcut } from "@earendil-works/elanor-react";
import type { KeySteps } from "@earendil-works/p4/v1";
import { keyLabel } from "@earendil-works/p4/v1/web/kit";

/** `steps` as key caps on this device (`apple`): one cap per step. */
export function KeyCaps({ steps, apple }: { readonly steps: KeySteps; readonly apple: boolean }) {
	return (
		<KeyboardShortcut data-key-caps="">
			{steps.map((step, at) => (
				// A step's place is its identity: a key's steps never reorder.
				// biome-ignore lint/suspicious/noArrayIndexKey: the steps of one key, fixed
				<KeyboardKey key={at}>{keyLabel([step], apple)}</KeyboardKey>
			))}
		</KeyboardShortcut>
	);
}
