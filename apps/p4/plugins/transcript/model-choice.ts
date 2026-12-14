// A conversation's model choice as the composer's `ModelPicker` shows it (Ramiz's model choice in p3's max-roam): a
// pick shows at once, before the server takes it; if refused, the previous choice shows again and a notice above the
// field says why, naming the thinking level when only it changed, else the model. The picker never hands over the
// choice it shows (`ModelPicker`: picked again, it changes nothing).

import type { Context } from "@earendil-works/p4/v1";
import type { ModelChoice } from "@earendil-works/p4/v1/harness";
import type { ProviderRows } from "@earendil-works/p4/v1/providers";
import { useAction, useMessages } from "@earendil-works/p4/v1/web";
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ComposerProps } from "./contract.web.ts";
import { messages } from "./messages.ts";

/**
 * What sets the composer's conversation's model: the agent thing's `setModel` where the person has Configure (p3: the
 * session object's, with Manage).
 */
export type ModelSetter = (model: ModelChoice, context: Context) => Promise<unknown>;

/** The choice to show, the notice of refused picks, and the picks. */
export type ShownModelChoice = {
	/**
	 * The last pick until the session's row moves on from the choices it was made over or the server refuses it; else
	 * the row's (`undefined` while it loads).
	 */
	readonly chosen: ModelChoice | null | undefined;
	/** The refusals since the last pick, each named, for the composer's `notice`; cleared by its `onClose`. */
	readonly notice: ComposerProps["notice"];
	/** Picks a choice: a model, or a thinking level for the shown model (`ModelPicker`'s `onChange`). */
	readonly choose: (choice: ModelChoice) => void;
};

/**
 * The last pick, and the session's choices it shows over: the one it was made over and the earlier picks still in
 * flight, any of which the server may take first.
 */
export type Pending = { readonly choice: ModelChoice; readonly over: readonly (ModelChoice | null | undefined)[] };

/**
 * The choice to show: `saved`, or the pick in flight through `setter` (`undefined`: the person may not choose);
 * `models` names a refused model. A pick is written at once, unordered against the conversation's sends: a send right
 * after it may still go to the previous model (the session's settings reach the worker eventually).
 */
export function useModelChoice(
	saved: ModelChoice | null | undefined,
	setter: ModelSetter | undefined,
	models: readonly ProviderRows[] | undefined,
): ShownModelChoice {
	const [pending, setPending] = useState<Pending>();
	const [notice, setNotice] = useState<ComposerProps["notice"]>();
	// Cleared during render, not in an effect, so no frame shows the stale pick.
	const showing = shownPick(pending, saved);
	if (pending !== undefined && showing === undefined) setPending(undefined);
	const chosen = showing === undefined ? saved : showing.choice;
	const dismiss = useCallback(() => setNotice(undefined), []);
	// A pick's calls: two picks may be in flight (each one counts), a refusal in the reader's words.
	const { overlap } = useAction();
	// `t` may be a new function each render; read through a ref when a pick fails, so `choose` keeps its identity while
	// an answer streams (the footer is memoized on it).
	const { t } = useMessages(messages);
	const latest = useRef({ t, models });
	useLayoutEffect(() => {
		latest.current = { t, models };
	});
	const choose = useCallback(
		(next: ModelChoice) => {
			if (setter === undefined) return;
			const level = levelPicked(chosen ?? null, next);
			const mine: Pending = {
				choice: next,
				over: showing === undefined ? [saved] : [...showing.over, showing.choice],
			};
			setPending(mine);
			setNotice(undefined);
			void overlap((ctx) => setter(next, ctx)).then((result) => {
				if (result.kind === "done") {
					// Taken: drop the pick's own choice from `over`. Else after picks medium, high, medium the pick stays
					// pending while the row is medium and hides a later change back to high from outside.
					setPending((now) =>
						now === mine ? { ...mine, over: mine.over.filter((each) => !sameChoice(each, mine.choice)) } : now,
					);
					return;
				}
				setPending((now) => (now === mine ? undefined : now));
				// Names the pick: two picks in flight may both be refused, or one after a later pick was taken.
				const { t, models } = latest.current;
				const line = level
					? t("levelRefused", next.thinking, result.error)
					: t("modelRefused", modelName(models, next), result.error);
				setNotice((now) => ({ text: now === undefined ? line : `${now.text}; ${line}`, onClose: dismiss }));
			});
		},
		[setter, chosen, saved, showing, dismiss, overlap],
	);
	// One answer while its parts are: a caller may key a memo on it.
	return useMemo(() => ({ chosen, notice, choose }), [chosen, notice, choose]);
}

/**
 * The pick to show over `saved`: while the saved choice is one it was made over; any other means the server took it,
 * or someone changed the choice since (then none).
 */
export function shownPick(pending: Pending | undefined, saved: ModelChoice | null | undefined): Pending | undefined {
	return pending?.over.some((each) => sameChoice(saved, each)) ? pending : undefined;
}

/**
 * Whether `next` picks only another thinking level for the model `current` names: the model the same, the level not.
 */
export function levelPicked(current: ModelChoice | null, next: ModelChoice): boolean {
	return (
		current !== null &&
		current.provider === next.provider &&
		current.model === next.model &&
		current.thinking !== next.thinking
	);
}

/** The name of the model `choice` names among `models`, else its id (a model no longer offered). */
function modelName(models: readonly ProviderRows[] | undefined, choice: ModelChoice): string {
	const row = models?.find(({ provider }) => provider === choice.provider);
	return row?.models.find(({ model }) => model === choice.model)?.name ?? choice.model;
}

/** Whether two choices are the same, field by field (`null`: the agent's default; `undefined`: not loaded). */
function sameChoice(a: ModelChoice | null | undefined, b: ModelChoice | null | undefined): boolean {
	if (a == null || b == null) return a === b;
	return a.provider === b.provider && a.model === b.model && a.thinking === b.thinking;
}
