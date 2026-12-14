// The model provider Make step, over Auth's shared sign-in form.

import type { InputOf } from "@earendil-works/p4/v1";
import type { AttemptId, FlowName } from "@earendil-works/p4/v1/auth";
import { type MakeProps, useMakeState, useMessages } from "@earendil-works/p4/v1/web";
import { SignInForm } from "@earendil-works/p4/v1/web/auth";
import { type ComponentType, useState } from "react";
import { messages } from "./messages.ts";
import type { BuiltInModelProvider } from "./own.ts";

/**
 * The make form of the model provider kind whose flow is `flow` (signing in to `providerName`): the sign-in; the
 * frame's Make is held, saying to finish signing in first, until the attempt is done; inert while the frame makes it
 * (`blocked`), so a choice changed then never goes unmade.
 */
export function signInMake(
	flow: FlowName,
	providerName: string,
): ComponentType<MakeProps<InputOf<BuiltInModelProvider>>> {
	return function SignInMake({ onState, blocked }) {
		const { t } = useMessages(messages);
		const [done, setDone] = useState<AttemptId | undefined>(undefined);
		useMakeState(
			onState,
			() =>
				done === undefined
					? { kind: "missing", line: t("finishSignIn") }
					: { kind: "ready", input: { attempt: done } },
			[done, t],
		);
		// While the frame makes the provider, the sign-in it was handed stays as it is: nothing in the form takes input.
		return (
			<div data-providers-make={blocked ? "blocked" : ""} inert={blocked}>
				<SignInForm flow={flow} name={providerName} onDone={setDone} onUndone={() => setDone(undefined)} />
			</div>
		);
	};
}
