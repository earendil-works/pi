// The sign-in press (`SignInPress` from `/v1/web/auth`): a sign-in whose card the caller draws for each state, the
// attempt the sign-in form's (`useSignInAttempt`). Under the card, the attempt's steps while it needs the person there:
// a question asked in place (a key), a device code, an end with Try again, the return address to paste where this
// browser can't reach it. A wait on the provider's page in the tab the press opened shows no steps: the card's waiting
// state says it, its Cancel ends it; under it the form's "Doesn't work?" where the flow leaves a way out (the address
// the browser ended on, pasted; the choice's other ways), unfolding in place.

import { ErrorLine, useMessages } from "@earendil-works/p4/v1/web";
import { attemptNeeds } from "./attempt-needs.ts";
import { AttemptSteps } from "./attempt-steps.tsx";
import type { SignInPressProps, SignInPressState } from "./contract.web.ts";
import { DoesntWork, DoesntWorkButton, useDoesntWork } from "./doesnt-work.tsx";
import { messages } from "./messages.ts";
import { useSignInAttempt } from "./sign-in-attempt.ts";
import styles from "./sign-in-form.module.css";

/** The press: see the file's head. */
export function SignInPressView({ flow, name, methods: only, onDone, children }: SignInPressProps) {
	const { t } = useMessages(messages);
	const attempt = useSignInAttempt({ flow, methods: only, onDone, onUndone: undefined, forThing: undefined });
	const { hold, methods, chosen, shown, action, cancelling, signIn, retry, cancel, answer } = attempt;
	const { asking, unreachable, paste, others, offersHelp } = attemptNeeds(shown, location.origin);
	const help = useDoesntWork(attempt, offersHelp);
	const state: SignInPressState =
		hold.kind === "loading"
			? LOADING
			: hold.kind === "unavailable"
				? { kind: "none", why: hold.why ?? t("noSignIn") }
				: hold.kind === "failed"
					? { kind: "none", why: hold.error }
					: methods === undefined || chosen === undefined
						? { kind: "none", why: t("noSignIn") }
						: shown?.status === "working"
							? { kind: "waiting", cancel: () => cancel(shown.attempt) }
							: shown?.status === "done"
								? DONE
								: { kind: "rest", start: () => signIn(chosen), pending: action.pending };
	// Under the card only what needs the person there: an end (Try again), a question asked in place, a device code.
	const steps =
		shown?.status === "ended" ||
		(shown?.status === "working" &&
			(asking !== null || shown.notices.some((notice) => notice.type === "device_code")));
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
