// The methods of a flow as action rows, each starting its own: the sign-in form's row press shows them under its
// Sign in row, the sign-in press under the caller's card. Each label is the server's (the flow's method label).

import { ActionRow, useMessageText } from "@earendil-works/p4/v1/web";
import type { OfferedMethod } from "./sign-in-attempt.ts";

/** What the method rows take: the methods, whether a call is out (the rows held), and the pick of one. */
export type MethodRowsProps = {
	readonly methods: readonly OfferedMethod[];
	readonly pending: boolean;
	readonly onPick: (method: string) => void;
};

/** The methods as rows, to sit in a `RowList` (see the file's head). */
export function MethodRows({ methods, pending, onPick }: MethodRowsProps) {
	const text = useMessageText();
	return methods.map(({ method, label }) => (
		<ActionRow
			data={{ "data-providers-method-start": method }}
			disabled={pending}
			key={method}
			label={text(label)}
			onChoose={() => onPick(method)}
		/>
	));
}
