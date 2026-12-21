// `PersonInitial`'s implementation (the token is the chrome's contract's, `/v1/web/chrome`): a person's initial in a
// soft circle, hidden from assistive technology (its placer names the person).

import type { ComponentProps } from "react";
import type { PersonInitial } from "./contract.web.ts";
import styles from "./person-initial.module.css";

/** `name`'s first character, upper-cased, in a circle of `size`. */
export function PersonInitialPart({ name, size = "medium" }: ComponentProps<typeof PersonInitial>) {
	return (
		<span aria-hidden className={styles.initial} data-person-initial="" data-size={size}>
			{Array.from(name)[0]?.toUpperCase()}
		</span>
	);
}
