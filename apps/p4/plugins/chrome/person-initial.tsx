// `PersonInitial`'s implementation (the token is the chrome's contract's, `/v1/web/chrome`): a person's initial in a
// soft circle, hidden from assistive technology (its placer names the person).

import styles from "./person-initial.module.css";

/** `name`'s first character, upper-cased, in a circle. */
export function PersonInitialPart({ name }: { readonly name: string }) {
	return (
		<span aria-hidden className={styles.initial} data-person-initial="">
			{Array.from(name)[0]?.toUpperCase()}
		</span>
	);
}
