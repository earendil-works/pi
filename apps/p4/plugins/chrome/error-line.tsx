// The chrome's one failure line: what an action of the chrome that failed says (Sign out, a sign-in's End, More), in
// the reader's language (`useAction`'s text), where the action was (under Sign out in the account menu, in the places
// sheet, on `/me`): Elanor's text in the negative colour, wrapping to its full words, announced as an alert; nothing
// while there is none.

import { Text } from "@earendil-works/elanor-react";
import styles from "./error-line.module.css";

/** `text`, a failed action's words, as the chrome's failure line; nothing for none. */
export function ErrorLine({ text }: { readonly text: string | undefined }) {
	if (text === undefined) return null;
	return (
		<Text className={styles.line} data-chrome-error="" role="alert">
			{text}
		</Text>
	);
}
