// The chrome's one failure line: what an action of the chrome that failed says (Sign out, a sign-in's End, More), in
// the reader's language (`useAction`'s text), as a negative chip announced as an alert, truncating where it is short
// of room (its text whole); nothing while there is none.

import { Chip } from "@earendil-works/elanor-react";
import styles from "./error-line.module.css";

/** `text`, a failed action's words, as the chrome's failure line; nothing for none. */
export function ErrorLine({ text }: { readonly text: string | undefined }) {
	if (text === undefined) return null;
	return (
		<Chip.Root data-chrome-error="" density="compact" role="alert" semantic="negative" variant="soft">
			<Chip.Label>
				<span className={styles.text}>{text}</span>
			</Chip.Label>
		</Chip.Root>
	);
}
