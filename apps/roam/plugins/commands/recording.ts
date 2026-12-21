// Recording a key by pressing it, for the keys editor's field (target §21, "Commands and keys"): a press holding a
// modifier other than Shift, or a function key, is recorded as the key's first step (written as a person writes it on
// this device, `pressedStep`); any press within a second of it is its second step, and a press after that starts a new
// key. Plain keys type into the field, so a key no press can record (Escape, which cancels, or Enter, which takes the
// key) is written by its name: `escape`, `mod+k s`. Tab moves the focus as always. Pure: the field calls it in its own
// `keydown` and prevents the default of what it records, so the page's dispatcher leaves those presses alone.

import { isPlainStep, type KeyStep, keyText, stepText } from "@earendil-works/pi-roam/v1";
import { isModifierKey, pressedOf, pressedStep } from "@earendil-works/pi-roam/v1/web/kit";

/** The field as it records: its text, and the first step pressed with its time, while a second may follow. */
export type Recording = {
	readonly text: string;
	readonly first: { readonly step: KeyStep; readonly at: number } | undefined;
};

/** Nothing typed or recorded. */
export const EMPTY_RECORDING: Recording = { text: "", first: undefined };

/** How long after a first step the next press is its second, in milliseconds. */
export const SECOND_STEP_MS = 1000;

/** What one press does to the field. */
export type RecordStep =
	/** Recorded: the field's text becomes the key so far (the press is the field's: its default prevented). */
	| { readonly kind: "recorded"; readonly recording: Recording }
	/** Enter: take the key the field holds. */
	| { readonly kind: "commit" }
	/** Escape: stop recording. */
	| { readonly kind: "cancel" }
	/** Not a step: the press goes on (typing into the field, Tab, a modifier alone, an input method). */
	| { readonly kind: "leave" };

/** What a press of `event` at `now` does to `recording`, read on a Mac (`apple`) or elsewhere. */
export function recordPress(recording: Recording, event: KeyboardEvent, apple: boolean, now: number): RecordStep {
	if (event.isComposing || isModifierKey(event.key)) return LEAVE;
	const step = pressedStep(pressedOf(event), apple);
	const plain = isPlainStep(step) && !step.shift;
	if (plain && step.key.kind === "name" && step.key.name === "escape") return { kind: "cancel" };
	if (plain && step.key.kind === "name" && step.key.name === "enter") return { kind: "commit" };
	if (step.key.kind === "name" && step.key.name === "tab") return LEAVE;
	const { first } = recording;
	if (first !== undefined && now - first.at <= SECOND_STEP_MS)
		return { kind: "recorded", recording: { text: keyText([first.step, step]), first: undefined } };
	if (isPlainStep(step)) return LEAVE;
	return { kind: "recorded", recording: { text: stepText(step), first: { step, at: now } } };
}

const LEAVE: RecordStep = { kind: "leave" };
