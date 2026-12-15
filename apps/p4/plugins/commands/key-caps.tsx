// A key drawn as key caps for people (target §21, "Commands and keys"): Elanor's `KeyboardShortcut`, one
// `KeyboardKey` per step as this device writes it (`keyLabel`: "⇧⌘T" on a Mac, "Ctrl+Shift+T" elsewhere). In Elanor's
// type for keys in running text, menus and tooltips unless the place showing them gives a class of its own (the keys
// section: its rows' size), on the shortcut and each key, where Elanor sets the type.

import { KeyboardKey, KeyboardShortcut } from "@earendil-works/elanor-react";
import type { KeySteps } from "@earendil-works/p4/v1";
import { keyLabel } from "@earendil-works/p4/v1/web/kit";

/** `steps` as key caps on this device (`apple`): one cap per step; `className` on the caps and on each key. */
export function KeyCaps({
	steps,
	apple,
	className,
}: {
	readonly steps: KeySteps;
	readonly apple: boolean;
	readonly className?: string;
}) {
	return (
		<KeyboardShortcut className={className} data-key-caps="">
			{steps.map((step, at) => (
				// A step's place is its identity: a key's steps never reorder.
				// biome-ignore lint/suspicious/noArrayIndexKey: the steps of one key, fixed
				<KeyboardKey className={className} key={at}>
					{keyLabel([step], apple)}
				</KeyboardKey>
			))}
		</KeyboardShortcut>
	);
}
