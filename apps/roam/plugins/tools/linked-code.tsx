// Plain code in a coding tool's step (a command's output, an error, a file's content in no language) with the files it
// names at a line linked to them (`output-paths.ts` finds them, `FileLinks` around the step links them): a path links
// from its form, its machine asked only when it is pressed (a path naming no file searched for, several or none said
// in a popover at the link). The code's text stays as written (the links are its own words), so it reads, selects and copies as it is.

import { CodeText } from "@earendil-works/pi-roam/v1/web";
import { useFileLink } from "@earendil-works/pi-roam/v1/web/files";
import { useMemo } from "react";
import styles from "./code-block.module.css";
import { type OutputPart, outputParts } from "./output-paths.ts";

/** `code`, plain, its paths at a line linked (see the file's head). */
export function LinkedCode({ code }: { readonly code: string }) {
	const parts = useMemo(() => outputParts(code), [code]);
	if (parts.length === 1 && parts[0]?.kind === "words") return <CodeText code={code} language={undefined} />;
	return parts.map((part, index) =>
		part.kind === "words" ? (
			part.text
		) : (
			// biome-ignore lint/suspicious/noArrayIndexKey: the parts of one text, in order.
			<PathAtLine key={index} part={part} />
		),
	);
}

/** A path at a line as written: a link to its file at that line (asked of its machine when pressed). */
function PathAtLine({ part }: { readonly part: Extract<OutputPart, { kind: "path" }> }) {
	const open = useFileLink(part.path);
	if (open === undefined) return part.text;
	return (
		<button
			className={styles.pathLink}
			data-tools-path={part.path}
			onClick={(event) => open(part.line, event.currentTarget)}
			type="button"
		>
			{part.text}
		</button>
	);
}
