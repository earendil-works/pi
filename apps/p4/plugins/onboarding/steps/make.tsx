// The make step's control: none. The card's embedded session holds the widget prompt in its composer (`promptOf`);
// the widget the agent makes lights up in the session's frame.

import type { StepProps } from "../step-props.ts";

/** The make step's control: none (see the file's head). */
export function MakeStep(_props: StepProps) {
	return null;
}
