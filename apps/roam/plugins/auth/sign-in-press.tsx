// The sign-in press (`SignInPress` from `/v1/web/auth`): a sign-in whose card the caller draws for each state, the
// attempt the sign-in form's (`useSignInAttempt`). With one method the card's press starts it; with several it opens
// the methods, rows Auth draws (`MethodRows`, as the sign-in form's row press shows them) and the caller places inside
// its card (the state's `options`, kept at rest so the card can fold them smoothly), the first focused; the pick starts
// one, Escape among them folds them. Under the card, the attempt's steps while it needs the person there:
// a question asked in place (a key), a device code, an end with Try again, the return address to paste where this
// browser can't reach it, and the provider's address as a link once the attempt has one, "Waiting for you to sign in…"
// under it, as the sign-in form draws them: the tab the press opened goes there by itself, but a host or a browser
// that refused the tab (the Mac app's web view gives none) leaves the link the only way there. Until the address
// comes the card's waiting state says it waits; its Cancel ends it. Under the steps the form's "Doesn't work?" where
// the flow leaves a way out (the address the browser ended on, pasted; the choice's other ways), unfolding in place.

import { ErrorLine, RowList, useMessages } from "@earendil-works/pi-roam/v1/web";
import { type KeyboardEvent, useLayoutEffect, useRef, useState } from "react";
import { attemptNeeds } from "./attempt-needs.ts";
import { AttemptSteps } from "./attempt-steps.tsx";
import type { SignInPressProps, SignInPressState } from "./contract.web.ts";
import { DoesntWork, DoesntWorkButton, useDoesntWork } from "./doesnt-work.tsx";
import { messages } from "./messages.ts";
import { MethodRows } from "./method-rows.tsx";
import { useSignInAttempt } from "./sign-in-attempt.ts";
import styles from "./sign-in-form.module.css";

/** The press: see the file's head. */
export function SignInPressView({ flow, name, methods: only, onDone, children }: SignInPressProps) {
	const { t } = useMessages(messages);
	const attempt = useSignInAttempt({ flow, methods: only, onDone, onUndone: undefined, forThing: undefined });
	const { hold, methods, chosen, shown, action, cancelling, signIn, retry, cancel, answer } = attempt;
	const { asking, unreachable, paste, others, offersHelp } = attemptNeeds(shown, location.origin);
	const help = useDoesntWork(attempt, offersHelp);
	// The methods open to pick one; still open after the pick until its attempt shows (or its start failed: the person
	// picks again).
	const [picking, setPicking] = useState(false);
	if (picking && shown !== undefined && shown.status !== "ended") setPicking(false);
	const choosing = picking && (shown === undefined || shown.status === "ended");
	const choice = useRef<HTMLDivElement>(null);
	// The first method takes the focus as the choice opens.
	useLayoutEffect(() => {
		if (choosing) choice.current?.querySelector("button")?.focus();
	}, [choosing]);
	// Under the card only what needs the person there: an end (Try again), a question asked in place, a device code, the
	// provider's address to open.
	const asksHere =
		shown?.status === "working" &&
		(asking !== null || shown.notices.some((notice) => notice.type === "device_code" || notice.type === "auth_url"));
	const steps = (shown?.status === "ended" && !choosing) || asksHere;
	const foldOnEscape = (event: KeyboardEvent) => {
		if (event.key !== "Escape") return;
		event.preventDefault();
		// Base UI also listens on the document: folding the methods must not dismiss the drawer.
		event.stopPropagation();
		setPicking(false);
	};
	const options =
		methods !== undefined && methods.length > 1 ? (
			// Escape folds the choice here, not the page part around it.
			// biome-ignore lint/a11y/useSemanticElements: a fieldset's legend would show; the group names the choice.
			<div
				aria-label={t("method")}
				className={`${styles.form} ${styles.options}`}
				data-providers-methods=""
				onKeyDown={foldOnEscape}
				ref={choice}
				role="group"
			>
				<RowList>
					<MethodRows methods={methods} onPick={signIn} pending={action.pending} plain />
				</RowList>
			</div>
		) : null;
	const state: SignInPressState =
		hold.kind === "loading"
			? LOADING
			: hold.kind === "unavailable"
				? { kind: "none", why: hold.why ?? t("noSignIn") }
				: hold.kind === "failed"
					? { kind: "none", why: hold.error }
					: methods === undefined || chosen === undefined
						? { kind: "none", why: t("noSignIn") }
						: choosing
							? { kind: "choosing", options, cancel: () => setPicking(false) }
							: shown?.status === "working"
								? { kind: "waiting", cancel: () => cancel(shown.attempt), asksHere }
								: shown?.status === "done"
									? DONE
									: {
											kind: "rest",
											start: () => (methods.length > 1 ? setPicking(true) : signIn(chosen)),
											pending: action.pending,
											options,
										};
	return (
		<>
			{children(state)}
			{shown !== undefined && steps ? (
				<AttemptSteps
					asking={asking}
					attempt={shown}
					onAnswer={answer}
					onRetry={(again) => retry(shown.method, again)}
					pending={action.pending}
					providerName={name}
					repeatable={shown.chose !== null}
					unreachable={unreachable}
				/>
			) : null}
			{help.unfolded ? (
				<DoesntWork
					onAnswer={help.onAnswer}
					onOther={help.onOther}
					others={others}
					paste={paste}
					pending={action.pending}
					providerName={name}
				/>
			) : offersHelp ? (
				<div className={styles.actions}>
					<DoesntWorkButton onUnfold={help.unfold} />
				</div>
			) : null}
			<ErrorLine text={action.error ?? cancelling.error} />
		</>
	);
}

const LOADING: SignInPressState = { kind: "loading" };
const DONE: SignInPressState = { kind: "done" };
