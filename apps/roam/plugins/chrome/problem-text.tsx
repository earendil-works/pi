// A plugin source's trouble in its words, as the server says it: the addresses Pi Roam gives in them, git's pages for
// getting it (`src/plugin-sources/git-tool.ts`), are links that open beside Pi. Nothing else is one: the rest may be npm's,
// git's or a repository's own words.

import { Link } from "@earendil-works/elanor-react";
import styles from "./problem-text.module.css";

/** `text` with Pi Roam's own addresses as links. */
export function ProblemText({ text }: { readonly text: string }) {
	// Split by a group, every second part is an address.
	return text.split(OWN_ADDRESS).map((part, at) =>
		at % 2 === 0 ? (
			part
		) : (
			<Link
				className={styles.link}
				data-chrome-problem-link=""
				href={part}
				// biome-ignore lint/suspicious/noArrayIndexKey: the parts of one text, in their order.
				key={at}
				rel="noopener noreferrer"
				target="_blank"
			>
				{part}
			</Link>
		),
	);
}

const OWN_ADDRESS = /(https:\/\/git-scm\.com\/install\/(?:mac|linux|windows)\b)/;

/** The failure line of a source's `text`, as `ErrorLine` draws one; nothing without one. */
export function ProblemLine({ text }: { readonly text: string | undefined }) {
	if (text === undefined) return null;
	return (
		<p className={styles.line} data-error-line="" role="alert">
			<ProblemText text={text} />
		</p>
	);
}
