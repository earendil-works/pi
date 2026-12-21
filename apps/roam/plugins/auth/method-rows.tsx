// The methods of a flow as action rows, each starting its own: the sign-in form's row press shows them under its
// Sign in row, the sign-in press inside the caller's card. Each label is the server's (the flow's method label).

import { ActionRow, useMessageText } from "@earendil-works/pi-roam/v1/web";
import type { OfferedMethod } from "./sign-in-attempt.ts";

/**
 * What the method rows take: the methods, whether a call is out (the rows held), the pick of one, and whether they read
 * in the text's colour (`plain`: options inside a caller's card) rather than as links.
 */
export type MethodRowsProps = {
	readonly methods: readonly OfferedMethod[];
	readonly pending: boolean;
	readonly onPick: (method: string) => void;
	readonly plain?: boolean;
};

/** The methods as rows, to sit in a `RowList` (see the file's head). */
export function MethodRows({ methods, pending, onPick, plain }: MethodRowsProps) {
	const text = useMessageText();
	return methods.map(({ method, label }) => (
		<ActionRow
			data={{ "data-providers-method-start": method }}
			disabled={pending}
			key={method}
			label={text(label)}
			onChoose={() => onPick(method)}
			plain={plain}
		/>
	));
}
