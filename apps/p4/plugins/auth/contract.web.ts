// The shared external sign-in form's component token; the Auth web facet supplies its implementation.

import type { AttemptId, FlowName } from "@earendil-works/p4/v1";
import { plugin } from "@earendil-works/p4/v1/web";

/** What the form needs: the flow, its service's display name, and where a finished attempt goes. */
export type SignInFormProps = {
	readonly flow: FlowName;
	readonly serviceName: string;
	readonly onDone: (attempt: AttemptId) => void;
};

/** Draws an external sign-in and hands the consumer its finished attempt id, never its credential. */
export const SignInForm = plugin("pi.auth").component<SignInFormProps>("sign-in-form");
