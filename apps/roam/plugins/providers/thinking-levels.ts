// The thinking levels of a chosen model as the model picker and the menu show them: whether there is one to show
// (`levelsShown`), which it offers (`offeredLevels`), and which one a choice's level runs at (`levelRunAt`); and a choice
// as other plugins' texts name it (`shownChoice`, in the providers' page contract).

import { type ModelChoice, THINKING_LEVELS, type ThinkingLevel } from "@earendil-works/pi-roam/v1/harness";
import type { ProviderRows } from "./contract.ts";
import { type OfferedModel, offeredModel } from "./model-offer.ts";

/** Whether a choice has a thinking level to show: its model reasons, or is not offered (nothing says it doesn't). */
export function levelsShown(chosen: OfferedModel | undefined): boolean {
	return chosen === undefined || chosen.model.reasoning;
}

/** The levels `chosen` runs at; every one for a model not offered (or while the models load: nothing says which). */
export function offeredLevels(chosen: OfferedModel | undefined): readonly ThinkingLevel[] {
	return chosen === undefined ? THINKING_LEVELS : chosen.model.thinkingLevels;
}

/**
 * The level a choice of `level` runs at on `chosen`: `level` where it offers it, else the next higher one it offers,
 * else its highest. A copy of the rule of pi-ai's `clampThinkingLevel`, which takes a whole model definition where the
 * page has only the levels; a test holds the two together.
 */
export function levelRunAt(level: ThinkingLevel, chosen: OfferedModel | undefined): ThinkingLevel {
	const levels = offeredLevels(chosen);
	const asked = THINKING_LEVELS.indexOf(level);
	return levels.find((each) => THINKING_LEVELS.indexOf(each) >= asked) ?? levels.at(-1) ?? "off";
}

/**
 * `choice` as a text names it: its model's name among `models` (its id while they load, `undefined`, and for a model not
 * offered) and the thinking level it runs at, as the model picker shows it. What is saved stays the choice.
 */
export function shownChoice(
	models: readonly ProviderRows[] | undefined,
	choice: ModelChoice,
): { readonly name: string; readonly thinking: ThinkingLevel } {
	const chosen = offeredModel(models, choice);
	return { name: chosen?.model.name ?? choice.model, thinking: levelRunAt(choice.thinking, chosen) };
}
