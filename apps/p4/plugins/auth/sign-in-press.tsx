// The sign-in press (`SignInPress` from `/v1/web/auth`): a sign-in whose card the caller draws for each state, the
// attempt the sign-in form's (`useSignInAttempt`). Under the card, the attempt's steps while it needs the person there:
// a question asked in place (a key), a device code, an end with Try again, the return address to paste where this
// browser can't reach it. A wait on the provider's page in the tab the press opened shows no steps (its paste-back
// fallback neither, where the browser comes back by itself): the card's waiting state says it, its Cancel ends it.

import { ErrorLine, useMessages } from "@earendil-works/p4/v1/web";
import { AttemptSteps } from "./attempt-steps.tsx";
import { reachesReturn } from "./browser-return.ts";
import type { Attempt, Prompt } from "./contract.ts";
import type { SignInPressProps, SignInPressState } from "./contract.web.ts";
import { messages } from "./messages.ts";
import { useSignInAttempt } from "./sign-in-attempt.ts";

/** The press: see the file's head. */
export function SignInPressView({ flow, name, methods: only, onDone, children }: SignInPressProps) {
	const { t } = useMessages(messages);
	const { hold, methods, chosen, shown, action, cancelling, signIn, retry, cancel, answer } = useSignInAttempt({
		flow,
		methods: only,
		onDone,
		onUndone: undefined,
		forThing: undefined,
	});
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
	const steps = stepsOf(shown);
	return (
		<>
			{children(state)}
			{shown !== undefined && steps.shown ? (
				<AttemptSteps
					asking={steps.asking}
					attempt={shown}
					onAnswer={answer}
					onRetry={(again) => retry(shown.method, again)}
					pending={action.pending}
					providerName={name}
					repeatable={shown.chose !== null}
					unreachable={steps.unreachable}
				/>
			) : null}
			<ErrorLine text={action.error ?? cancelling.error} />
		</>
	);
}

const LOADING: SignInPressState = { kind: "loading" };
const DONE: SignInPressState = { kind: "done" };

/** What shows under the card: whether the steps do, the question asked in place, the host the browser can't reach. */
type UnderCard = {
	readonly shown: boolean;
	readonly asking: Prompt | null;
	readonly unreachable: string | undefined;
};

/**
 * What the attempt needs of the person under the card, as the sign-in form decides it: an end (Try again), a device
 * code, or a question asked in place. Pasting the browser's return address back is no step while this browser comes
 * back there by itself on the flow's own way (the card waits); it is one where the return can't be reached from here.
 */
function stepsOf(attempt: Attempt | undefined): UnderCard {
	if (attempt === undefined || attempt.status === "done") return NOTHING;
	if (attempt.status === "ended") return { shown: true, asking: null, unreachable: undefined };
	const asked = attempt.prompt;
	const waiting = attempt.notices.some((notice) => notice.type === "auth_url");
	const ours = attempt.chose ?? undefined;
	const offDefault = ours !== undefined && ours.option !== ours.default;
	const pasted = asked?.type === "manual_code" ? asked : undefined;
	const address = waiting ? pasted?.returnTo : undefined;
	const stranded = address !== undefined && !reachesReturn(address, location.origin) ? address : undefined;
	const asking = pasted !== undefined && !offDefault && stranded === undefined ? null : asked;
	const code = attempt.notices.some((notice) => notice.type === "device_code");
	return {
		shown: asking !== null || code,
		asking,
		unreachable: stranded === undefined ? undefined : new URL(stranded).host,
	};
}

const NOTHING: UnderCard = { shown: false, asking: null, unreachable: undefined };
