// A model provider's make step: the name, the shared sign-in form and Make once the attempt is done.

import { Button, Stack } from "@earendil-works/elanor-react";
import type { AttemptId, FlowName } from "@earendil-works/p4/v1";
import { type MakeProps, SignInForm } from "@earendil-works/p4/v1/web";
import { type ComponentType, useState } from "react";

/**
 * The make form of the model provider kind whose flow is `flow` (signing in to `providerName`): the sheet's name, the
 * sign-in, and Make once the attempt is done.
 */
export function signInMake(
	flow: FlowName,
	providerName: string,
): ComponentType<MakeProps<{ readonly attempt: AttemptId }>> {
	return function SignInMake({ name, submit, blocked, onReady }) {
		const [done, setDone] = useState<AttemptId | undefined>(undefined);
		return (
			<Stack gap="small">
				{name}
				<SignInForm flow={flow} onDone={setDone} serviceName={providerName} />
				<div>
					<Button
						data-providers-make=""
						disabled={done === undefined || blocked}
						onClick={() => done !== undefined && onReady({ attempt: done })}
					>
						{submit}
					</Button>
				</div>
			</Stack>
		);
	};
}
