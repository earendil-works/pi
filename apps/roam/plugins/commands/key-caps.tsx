// A key drawn as key caps for people (target §21, "Commands and keys"): Elanor's `KeyboardShortcut`, one `KeyboardKey`
// per key as this device writes it (`stepParts`): on a Mac its modifiers' signs and its key side by side (⇧ ⌘ T),
// elsewhere their names with "+" written between them (Ctrl + Shift + T), as Elanor's docs and VS Code draw keys. Each
// step is a group of its caps, the steps of a two-step key parted by a space. The text written is `keyLabel`'s ("⇧⌘T",
// "Ctrl+K Ctrl+S"), so the shortcut reads as it is written for people elsewhere. In Elanor's type for keys in running
// text, menus and tooltips unless the place showing them gives a class of its own (the keys section: its rows' size), on
// the shortcut and each key, where Elanor sets the type. `FirstKeyCaps` draws a command's first key in effect (the
// command menu's rows, its button's tooltip).

import { KeyboardKey, KeyboardShortcut } from "@earendil-works/elanor-react";
import type { KeyStep, KeySteps } from "@earendil-works/pi-roam/v1";
import { useRegistry } from "@earendil-works/pi-roam/v1/web";
import { appleDevice, bindingsOf, Commands, KeyRules, stepParts } from "@earendil-works/pi-roam/v1/web/kit";
import { Fragment } from "react";
import styles from "./key-caps.module.css";

/** `steps` as key caps on this device (`apple`): one cap per key, a step's together; `className` on the caps and each key. */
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
				<Fragment key={at}>
					{/* `keyLabel`'s space, for the text: a flex box draws none, the steps' room is `.step + .step`. */}
					{at === 0 ? null : " "}
					<StepCaps apple={apple} className={className} step={step} />
				</Fragment>
			))}
		</KeyboardShortcut>
	);
}

/** One step's caps: its modifiers in the device's order, then its key, the device's separator between them. */
function StepCaps({
	step,
	apple,
	className,
}: {
	readonly step: KeyStep;
	readonly apple: boolean;
	readonly className: string | undefined;
}) {
	const { modifiers, key, separator } = stepParts(step, apple);
	return (
		<span className={styles.step} data-key-step="">
			{modifiers.map((modifier) => (
				<Fragment key={modifier}>
					<KeyboardKey className={className}>{modifier}</KeyboardKey>
					{separator}
				</Fragment>
			))}
			<KeyboardKey className={className}>{key}</KeyboardKey>
		</span>
	);
}

/** The first key in effect for `command` on this device (the person's first) as key caps; nothing without one. */
export function FirstKeyCaps({ command }: { readonly command: string }) {
	const apple = appleDevice();
	const declared = useRegistry(Commands);
	const rules = useRegistry(KeyRules);
	const first = bindingsOf(declared, rules, apple).byCommand.get(command)?.[0];
	return first === undefined ? null : <KeyCaps apple={apple} steps={first.steps} />;
}
