// The person's sign-in attempt of one flow on a page (`useSignInAttempt`): what the sign-in form and the sign-in press
// share. It holds the person's sign-ins, picks the methods offered, resumes their running attempt of the flow, thing
// and target, starts one (a browser method's tab opened in the press itself), tries again, answers its questions,
// cancels it, cancels a running one when the page part goes, and hands a finished one to `onDone` (`onUndone` when
// the one shown is no longer finished). The credential is never in the page.

import type { Context } from "@earendil-works/pi-roam/v1";
import { type Action, type Hold, type Result, useAction, useHeld } from "@earendil-works/pi-roam/v1/web";
import { useContext, useEffect, useEffectEvent, useRef, useState } from "react";
import { pastedReturn } from "./browser-return.ts";
import {
	type Attempt,
	type AttemptId,
	CredentialSignIn,
	type FlowChoice,
	type FlowName,
	type PromptId,
	type SignInWay,
} from "./contract.ts";
import { type SignInForThing, SignInResume } from "./contract.web.ts";
import { type ProviderTab, useProviderTab } from "./provider-tab.ts";

/** The ways a start answers the flow's choice of way by: its default (a press), asking the person. */
const BY_DEFAULT: SignInWay = { kind: "default" };
const ASK: SignInWay = { kind: "ask" };

/** What the attempt reads of the person's sign-ins: the flows offered and their attempt. */
const SIGN_IN = ["flows", "attempt"] as const;

/** What a sign-in attempt takes: the flow, the methods offered (omitted: all), where it goes, a thing's sign-in. */
export type SignInAttemptArgs = {
	readonly flow: FlowName;
	readonly methods: readonly string[] | undefined;
	readonly onDone: (attempt: AttemptId) => void;
	readonly onUndone: (() => void) | undefined;
	readonly forThing: SignInForThing | undefined;
};

/** A method the flow offers: its id, its label (said by the server) and whether it signs in in a browser. */
export type OfferedMethod = FlowChoice["methods"][number];

/** The attempt as a page part draws it (see the file's head). */
export type SignInAttempt = {
	readonly hold: Hold<typeof CredentialSignIn, typeof SIGN_IN>;
	/** The methods offered; none while the flows load, or when the flow is not offered. */
	readonly methods: readonly OfferedMethod[] | undefined;
	/** The method chosen (by the person, else the running attempt's, else the first). */
	readonly chosen: string | undefined;
	/** The attempt shown: the person's of this flow, thing and target by the chosen method. */
	readonly shown: Attempt | undefined;
	readonly action: Action;
	readonly cancelling: Action;
	readonly choose: (method: string) => void;
	/** Starts `method` the default way, its tab opened now for a browser method. */
	readonly signIn: (method: string) => void;
	/** Tries `method` again: the same way where the failure lets it work again, else asking the way. */
	readonly retry: (method: string, again: "same" | "choose") => void;
	/** Starts `method` again with its choice of way answered by `option`. */
	readonly startOther: (method: string, option: string) => void;
	readonly cancel: (attempt: AttemptId) => void;
	readonly answer: (prompt: PromptId, value: string) => Promise<Result<null>>;
};

/** The person's attempt of `flow` (see the file's head). */
export function useSignInAttempt({
	flow,
	methods: only,
	onDone,
	onUndone,
	forThing,
}: SignInAttemptArgs): SignInAttempt {
	const hold = useHeld(CredentialSignIn, {}, SIGN_IN);
	const held = hold.kind === "ready" ? hold.held : undefined;
	// Its calls: one object per grant, so the callbacks and effects over them stay while the attempt changes.
	const sign = held?.plain;
	const flows = held?.data.flows;
	// Keep the previous way's Cancel until the new start answers, but never show or hand on its late success.
	const [replacing, setReplacing] = useState<Extract<Attempt, { status: "working" }>>();
	const attempt = replacing ?? held?.data.attempt;
	const action = useAction(held);
	const cancelling = useAction(held);
	const methods = methodsOf(flows, flow, only);
	const resume = useContext(SignInResume);
	const [startedHere, setStartedHere] = useState<AttemptId>();
	// The person's attempt of this flow for this thing and target by a method offered here, if any (a running one is
	// resumed, whichever of those methods it runs). One by another method is not this part's: its press replaces it; nor
	// one for another target in the same thing (another server of one MCP files thing). When a press authorizes creation, a matching
	// sign-in for another operation carries no consent: only the current press in this form counts.
	const mine =
		attempt !== null &&
		attempt !== undefined &&
		(resume === "matching" || attempt.attempt === startedHere) &&
		attempt.flow === flow &&
		attempt.thing === (forThing?.thing ?? null) &&
		attempt.target === (forThing?.target ?? "") &&
		methods?.some(({ method }) => method === attempt.method) === true
			? attempt
			: undefined;
	const [method, setMethod] = useState<string | undefined>(undefined);
	const chosen = method ?? mine?.method ?? methods?.[0]?.method;
	const shown = mine !== undefined && mine.method === chosen ? mine : undefined;
	const tab = useProviderTab(shown);
	// One start at a time. Cancel or leaving the part can withdraw it before we know the new attempt's id.
	const startWanted = useRef(false);
	// A sign-in for a thing starts through the thing, one for none through the person's sign-ins.
	// (A thing's flow, the MCP server's, asks no choice of way.)
	const startBy = (by: string, way: SignInWay, context: Context): Promise<AttemptId> =>
		forThing !== undefined ? forThing.start(by, context) : sign!.start({ flow, method: by, way }, context);
	// Starts `by`'s attempt, its choice of way answered by `way`; the tab opened for it, if any, follows it.
	const begin = (by: string, way: SignInWay) => {
		setMethod(by);
		action.run(async (ctx) => {
			startWanted.current = true;
			if (shown?.status === "working") setReplacing(shown);
			try {
				const started = await startBy(by, way, ctx);
				if (!startWanted.current) {
					tab.drop();
					await sign!.cancel({ attempt: started }, ctx);
					return;
				}
				if (resume === "started-here") setStartedHere(started);
				tab.waitFor(started);
			} catch (error) {
				// A failed start may not have replaced the old attempt on the server. Don't abandon it hidden.
				if (shown?.status === "working" && startWanted.current && resume === "started-here") {
					setStartedHere(undefined);
					void cancelling.run((ctx) => sign!.cancel({ attempt: shown.attempt }, ctx));
				}
				tab.drop();
				throw error;
			} finally {
				setReplacing(undefined);
			}
		});
	};
	// Try again where the failure lets the same way work again: the ended attempt's answer to its choice repeated (a tab
	// when that was the default). Else (and Sign in another way) the person picks the way: a tab only where the ended
	// attempt asked no choice (a flow without one: the tab closes if a choice comes first).
	const retry = (by: string, again: "same" | "choose") => {
		const made = shown?.chose ?? null;
		if (again === "same" && made !== null) {
			if (made.option === made.default) openTab(tab, methods, by);
			return begin(by, { kind: "option", option: made.option });
		}
		if (made === null) openTab(tab, methods, by);
		begin(by, ASK);
	};
	const asked = shown?.status === "working" ? shown.prompt : null;
	// The person's answer: a paste for an address goes as one.
	const answer = (prompt: PromptId, value: string) => {
		const returnTo = asked?.prompt === prompt && asked.type === "manual_code" ? asked.returnTo : undefined;
		const sent = returnTo === undefined ? value : pastedReturn(value, returnTo);
		return action.run((ctx) => sign!.answer({ prompt, value: sent }, ctx));
	};
	// A running attempt is cancelled when the part goes (Cancel, Escape, Back); a finished one stays for the make. The
	// action's call outlives the component (`run` holds its own context, and its answer sets nothing shown).
	const cancelRunning = useEffectEvent(() => {
		const running = mine?.status === "working" ? mine.attempt : undefined;
		if (running !== undefined) void cancelling.run((ctx) => sign!.cancel({ attempt: running }, ctx));
	});
	useEffect(
		() => () => {
			startWanted.current = false;
			cancelRunning();
		},
		[],
	);
	// The finished attempt handed on last: only the one shown counts (its method the chosen one).
	const handed = useRef<AttemptId | undefined>(undefined);
	const finished = shown?.status === "done" ? shown.attempt : undefined;
	useEffect(() => {
		if (handed.current === finished) return;
		handed.current = finished;
		if (finished === undefined) onUndone?.();
		else onDone(finished);
	}, [finished, onDone, onUndone]);
	return {
		hold,
		methods,
		chosen,
		shown,
		action,
		cancelling,
		choose: (by) => {
			// Returning to a method must not hand its finished attempt to the caller again.
			setStartedHere(undefined);
			setMethod(by);
		},
		signIn: (by) => {
			openTab(tab, methods, by);
			begin(by, BY_DEFAULT);
		},
		retry,
		startOther: (by, option) => begin(by, { kind: "option", option }),
		// Cancel runs its own calls: pressed while a start or an answer is out, it still goes.
		cancel: (id) => {
			// Stop accepting this attempt now: a success can cross the cancel on the wire.
			startWanted.current = false;
			setStartedHere(undefined);
			void cancelling.run((ctx) => sign!.cancel({ attempt: id }, ctx));
		},
		answer,
	};
}

/** The methods of `flow` among `flows`, only those in `only` when given. */
function methodsOf(
	flows: readonly FlowChoice[] | undefined,
	flow: FlowName,
	only: readonly string[] | undefined,
): readonly OfferedMethod[] | undefined {
	return flows
		?.find((offered) => offered.flow === flow)
		?.methods.filter(({ method }) => only?.includes(method) ?? true);
}

/** Opens a tab for a browser method in the press itself: a popup blocker allows one only there. */
function openTab(tab: ProviderTab, methods: readonly OfferedMethod[] | undefined, by: string): void {
	if (methods?.some((offered) => offered.method === by && offered.browser === true)) tab.open();
}
