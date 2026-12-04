// The session's model choice as the composer's pickers show it (Max's Composer spec, "Pick a model / level"): a pick
// shows at once, before the server takes it; if refused, the previous choice shows again and a notice above the field
// says why. A taken model pick records its provider as the one used last on this device (model-list.ts).

import { BACKGROUND_CONTEXT, type Context, type ModelChoice } from "@earendil-works/p3/v1";
import { useCallback, useLayoutEffect, useRef, useState } from "react";
// Other plugins' web contracts by path, never through `/v1/web` (see the transcript plugin's `session-view.tsx`).
import { useErrorText } from "../things/contract.web.tsx";
import { type ComposerProps, REFUSED_WITH_NOTICE } from "../transcript/contract.web.tsx";
import type { Entry } from "./model-facts.ts";
import { usedProvider } from "./model-list.ts";

/** What a pick asks for: a model or a thinking level. */
export type Choice =
	| { readonly kind: "model"; readonly entry: Entry }
	| { readonly kind: "thinking"; readonly level: ModelChoice["thinking"] };

/** What sets the session's model: its `SessionObject` where the person may Manage it. */
export type ModelSetter = {
	setModel(args: { readonly model: ModelChoice | null }, context: Context): Promise<null>;
};

/** The choice to show, the notice of refused picks, the picks, and when they apply. */
export type ShownModelChoice = {
	/**
	 * The last pick until the session's row moves on from the choices it was made over or the server refuses it; else
	 * the row's (`undefined` while it loads).
	 */
	readonly chosen: ModelChoice | null | undefined;
	/** The refusals since the last pick, each named, for the composer's `notice`; cleared by its `onClose`. */
	readonly notice: ComposerProps["notice"];
	/** Picks a model, or a thinking level for the shown model. */
	readonly choose: (choice: Choice) => void;
	/**
	 * Settles once every pick so far is answered, so a message sent after a pick goes to the picked model. Rejects with
	 * `REFUSED_WITH_NOTICE` when the last pick, unanswered at the call, is refused (`notice` says why).
	 */
	readonly applied: () => Promise<void>;
};

const TAKEN: Promise<boolean> = Promise.resolve(true);

/**
 * The last pick, and the session's choices it shows over: the one it was made over and the earlier picks still in
 * flight, any of which the server may take first.
 */
type Pending = { readonly choice: ModelChoice; readonly over: readonly (ModelChoice | null | undefined)[] };

/** The choice to show: `saved`, or the pick in flight through `setter` (`undefined`: the person may not choose). */
export function useModelChoice(
	saved: ModelChoice | null | undefined,
	setter: ModelSetter | undefined,
): ShownModelChoice {
	const [pending, setPending] = useState<Pending>();
	const [notice, setNotice] = useState<ComposerProps["notice"]>();
	// The pick shows while the session's choice is one it was made over; any other means the server took it, or
	// someone changed the choice since. Cleared during render, not in an effect, so no frame shows the stale pick.
	const showing = pending?.over.some((each) => sameChoice(saved, each)) ? pending : undefined;
	if (pending !== undefined && showing === undefined) setPending(undefined);
	const chosen = showing === undefined ? saved : showing.choice;
	const dismiss = useCallback(() => setNotice(undefined), []);
	// Every pick's answer (an earlier one may be answered after a later one), and whether the last one was taken.
	const answers = useRef<Promise<unknown>>(TAKEN);
	const lastTaken = useRef(TAKEN);
	const applied = useCallback(async () => {
		const [, taken] = await Promise.all([answers.current, lastTaken.current]);
		if (!taken) throw REFUSED_WITH_NOTICE;
	}, []);
	// `useErrorText` returns a new function each render; read through a ref when a pick fails, so `choose` keeps its
	// identity while an answer streams (the footer is memoized on it).
	const errorText = useErrorText();
	const latestErrorText = useRef(errorText);
	useLayoutEffect(() => {
		latestErrorText.current = errorText;
	});
	const choose = useCallback(
		(choice: Choice) => {
			if (setter === undefined) return;
			const current = chosen ?? null;
			let next: ModelChoice;
			if (choice.kind === "model") {
				const { login, model } = choice.entry;
				next = { login, model: model.id, thinking: current?.thinking ?? "medium" };
			} else {
				// The thinking picker is disabled while no model is chosen.
				if (current === null) return;
				next = { ...current, thinking: choice.level };
			}
			const mine: Pending = {
				choice: next,
				over: showing === undefined ? [saved] : [...showing.over, showing.choice],
			};
			setPending(mine);
			setNotice(undefined);
			const answered = setter.setModel({ model: next }, BACKGROUND_CONTEXT).then(
				() => {
					// Taken: drop the pick's own choice from `over`. Else after picks medium, high, medium the pick stays
					// pending while the row is medium and hides a later change back to high from outside.
					setPending((now) =>
						now === mine ? { ...mine, over: mine.over.filter((each) => !sameChoice(each, mine.choice)) } : now,
					);
					if (choice.kind === "model") usedProvider(choice.entry.providerName);
					return true;
				},
				(error: unknown) => {
					setPending((now) => (now === mine ? undefined : now));
					// Names the pick: two picks in flight may both be refused, or one after a later pick was taken.
					const what =
						choice.kind === "model"
							? `${choice.entry.model.name} wasn't chosen`
							: `Thinking level ${choice.level} wasn't set`;
					const line = `${what}: ${latestErrorText.current(error)}`;
					setNotice((now) => ({ text: now === undefined ? line : `${now.text}; ${line}`, onClose: dismiss }));
					return false;
				},
			);
			answers.current = answers.current.then(() => answered);
			lastTaken.current = answered;
			// Once answered, a refusal shows in the notice: a send after that is not refused and goes with the session's
			// choice.
			void answered.then(() => {
				if (lastTaken.current === answered) lastTaken.current = TAKEN;
			});
		},
		[setter, chosen, saved, showing, dismiss],
	);
	return { chosen, notice, choose, applied };
}

/** Whether two choices are the same, field by field (`null`: the agent's default; `undefined`: not loaded). */
function sameChoice(a: ModelChoice | null | undefined, b: ModelChoice | null | undefined): boolean {
	if (a == null || b == null) return a === b;
	return a.login === b.login && a.model === b.model && a.thinking === b.thinking;
}
