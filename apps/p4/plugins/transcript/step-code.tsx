// A labelled block of code in a step of the steps view or a call's card (a call's input, output, error or arguments):
// its label with a copy button at the row's end, clear of the code, then the code with its long lines wrapped; a
// failure's error marked in the negative colour, so it stands out among the steps. Longer code shows its first lines,
// faded out, and "Show more" opens the rest in place: nothing scrolls sideways, and nothing scrolls inside the pane
// that scrolls the steps (a wheel caught in a block). A diff's added and removed lines are marked in the positive and
// negative colours.

import { Button, CodeSnippet, CopyButton } from "@earendil-works/elanor-react";
import { useMessages } from "@earendil-works/p4/v1/web";
import { type ReactNode, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { StepCode } from "./contract.web.ts";
import { messages } from "./messages.ts";
import styles from "./step-code.module.css";

/**
 * A `<section>`: `label` and a copy button, then `code` wrapped, cut to its first lines until "Show more"; `error`
 * when it is a failure's error.
 */
export function CodeSection(props: { readonly label: ReactNode; readonly code: StepCode; readonly error?: boolean }) {
	const { label, code, error } = props;
	const { t } = useMessages(messages);
	return (
		<section className={styles.section} data-step-error={error === true ? "" : undefined}>
			<span className={styles.head}>
				<span className={styles.label}>{label}</span>
				<CopyButton value={code.code} aria-label={t("copy")} density="compact" />
			</span>
			<CutCode code={code} />
		</section>
	);
}

/** The code, cut to its box's height (the CSS's line count) while it is taller and not opened, with the toggle. */
function CutCode({ code }: { readonly code: StepCode }) {
	const { t } = useMessages(messages);
	const box = useRef<HTMLDivElement>(null);
	const snippet = useRef<HTMLDivElement>(null);
	const [cut, setCut] = useState(false);
	const [open, setOpen] = useState(false);
	// Measured, not counted: a long line wraps to many. Watched while it is closed, as output streaming in grows it and
	// a narrower pane wraps it to more lines; opened, it stays openable until closed again.
	useLayoutEffect(() => {
		const outer = box.current;
		const inner = snippet.current;
		if (open || outer === null || inner === null) return;
		const measure = () => setCut(inner.offsetHeight > outer.clientHeight);
		measure();
		const observer = new ResizeObserver(measure);
		observer.observe(inner);
		observer.observe(outer);
		return () => observer.disconnect();
	}, [open]);
	return (
		<>
			<div ref={box} className={styles.box} data-step-code={open ? "open" : cut ? "cut" : "whole"}>
				<CodeSnippet ref={snippet} data-language={code.language}>
					{code.language === "diff" ? <DiffLines diff={code.code} /> : code.code}
				</CodeSnippet>
			</div>
			{cut ? (
				<Button
					className={styles.toggle}
					hierarchy="tertiary"
					density="compact"
					aria-expanded={open}
					onClick={() => setOpen(!open)}
				>
					{open ? t("showLess") : t("showMore")}
				</Button>
			) : null}
		</>
	);
}

/** A diff's lines, each marked as added (`+`), removed (`-`), a hunk's head (`@@`) or context. */
function DiffLines({ diff }: { readonly diff: string }) {
	const lines = useMemo(() => diff.split("\n"), [diff]);
	return lines.map((line, index) => (
		// biome-ignore lint/suspicious/noArrayIndexKey: a diff's lines never move.
		<span key={index} className={styles.diffLine} data-diff={diffKind(line)}>
			{index === lines.length - 1 ? line : `${line}\n`}
		</span>
	));
}

/** How a diff's line changed the file, by its first character. */
function diffKind(line: string): "add" | "remove" | "hunk" | "same" {
	if (line.startsWith("@@")) return "hunk";
	if (line.startsWith("+")) return "add";
	if (line.startsWith("-")) return "remove";
	return "same";
}
