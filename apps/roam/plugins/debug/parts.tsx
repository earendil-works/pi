// The Session Info pane's building blocks, shared by its sections: a titled block, a figure, a list of key and value
// pairs, a fold that opens to its content, and raw text or JSON with a Copy button.

import { Collapsible, CopyButton } from "@earendil-works/elanor-react";
import { ChevronRightIcon, ExpandMoreIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useState } from "react";
import styles from "./info.module.css";
import { messages } from "./messages.ts";

/** A section's block: its heading (with what stands at its end), an optional note, its content. */
export function Block({
	title,
	end,
	note,
	children,
}: {
	readonly title: string;
	readonly end?: ReactNode;
	readonly note?: string | undefined;
	readonly children?: ReactNode;
}) {
	return (
		<section className={styles.block}>
			<h3 className={styles.heading}>
				<span>{title}</span>
				{end}
			</h3>
			{note === undefined ? null : <p className={styles.note}>{note}</p>}
			{children}
		</section>
	);
}

/** A row of figures, each a label over its value. */
export function Figures({ figures }: { readonly figures: readonly (readonly [label: string, value: ReactNode])[] }) {
	return (
		<div className={styles.figures}>
			{figures.map(([label, value]) => (
				<div className={styles.figure} key={label}>
					<span className={styles.figureLabel}>{label}</span>
					<span className={styles.figureValue}>{value}</span>
				</div>
			))}
		</div>
	);
}

/** Key and value pairs, one a line; a pair whose value is `null` is left out. */
export function Pairs({ pairs }: { readonly pairs: readonly (readonly [key: string, value: ReactNode])[] }) {
	return (
		<dl className={styles.pairs}>
			{pairs
				.filter(([, value]) => value !== null)
				.map(([key, value]) => (
					<Pair key={key} label={key} value={value} />
				))}
		</dl>
	);
}

/** One pair of `Pairs`. */
function Pair({ label, value }: { readonly label: string; readonly value: ReactNode }) {
	return (
		<>
			<dt>{label}</dt>
			<dd>{value}</dd>
		</>
	);
}

/**
 * A fold: its title (and what stands after it) as the trigger, its content rendered only while open, so a list of
 * hundreds of folds costs their titles.
 */
export function Fold({
	title,
	end,
	open: initial = false,
	children,
}: {
	readonly title: ReactNode;
	readonly end?: ReactNode;
	readonly open?: boolean;
	readonly children: () => ReactNode;
}) {
	const [open, setOpen] = useState(initial);
	return (
		<Collapsible.Root className={styles.fold} onOpenChange={setOpen} open={open}>
			<Collapsible.Trigger className={styles.foldTrigger}>
				{open ? <ExpandMoreIcon /> : <ChevronRightIcon />}
				<span className={styles.foldTitle}>{title}</span>
				{end}
			</Collapsible.Trigger>
			<Collapsible.Panel className={styles.foldPanel}>{open ? children() : null}</Collapsible.Panel>
		</Collapsible.Root>
	);
}

/** Text as stored, selectable, with a Copy button. */
export function Raw({ text }: { readonly text: string }) {
	const { t } = useMessages(messages);
	return (
		<div className={styles.block}>
			<div className={styles.preBar}>
				<CopyButton aria-label={t("copy")} copiedLabel={t("copied")} density="compact" value={text} />
			</div>
			<pre className={styles.pre} data-selectable="">
				{text}
			</pre>
		</div>
	);
}

/** A JSON value pretty-printed (see `Raw`). */
export function Json({ value }: { readonly value: unknown }) {
	return <Raw text={JSON.stringify(value, null, 2) ?? "undefined"} />;
}

/** About how many tokens `chars` characters are: 4 a token, as the providers' rule of thumb has it. */
export function tokensOf(chars: number): number {
	return Math.ceil(chars / 4);
}
