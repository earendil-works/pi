// The model provider Make step, over Auth's shared sign-in form.

import type { InputOf } from "@earendil-works/pi-roam/v1";
import type { AttemptId, FlowName } from "@earendil-works/pi-roam/v1/auth";
import { type MakeProps, useMakeState, useMessages } from "@earendil-works/pi-roam/v1/web";
import { SignInForm, SignInResume } from "@earendil-works/pi-roam/v1/web/auth";
import { type ComponentType, useState } from "react";
import { messages } from "./messages.ts";
import type { BuiltInModelProvider } from "./own.ts";

/** Only a sign-in started in this form can enable Make. The sheet or request owns the creation. */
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
				<SignInResume value="started-here">
					<SignInForm
						flow={flow}
						name={providerName}
						onDone={setDone}
						onUndone={() => setDone(undefined)}
						press="choices"
					/>
				</SignInResume>
			</div>
		);
	};
}
