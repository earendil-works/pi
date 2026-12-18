// The ask step's control (the reference's "first"): none. The card's embedded session holds the question in its
// composer (`promptOf`); the person sends it.

import type { StepProps } from "../step-props.ts";

/** The ask step's control: none (see the file's head). */
export function AskStep(_props: StepProps) {
	return null;
}
