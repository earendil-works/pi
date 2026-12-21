// A labelled block of code in a step of the steps view or a call's card (a call's input, output, error or arguments).
// A long line wraps at every width (`step-code.module.css`): nothing scrolls sideways, on a phone neither. Code of more than 12 lines draws its first 12 and "Show more" opens the rest in place:
// nothing scrolls down inside the pane that scrolls the steps (a wheel caught in a block).

import { Button, CodeSnippet, CopyButton } from "@earendil-works/elanor-react";
import { CodeText, ExpandLessIcon, ExpandMoreIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useMemo, useState } from "react";
import type { StepCode } from "./contract.web.ts";
import { messages } from "./messages.ts";
import styles from "./step-code.module.css";

/**
 * A `<section>`: `label` and a copy button, then `code`, cut to its first lines until "Show more"; `error` when it is a
 * failure's error.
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

/** The lines a closed block shows at most. */
const SHOWN = 12;

/** The code, its first `SHOWN` lines while it has more and is not opened, with the toggle. */
function CutCode({ code }: { readonly code: StepCode }) {
	const { t } = useMessages(messages);
	const [open, setOpen] = useState(false);
	const lines = useMemo(() => code.code.split("\n"), [code.code]);
	const cut = lines.length > SHOWN;
	const shown = useMemo(
		() => (cut && !open ? lines.slice(0, SHOWN).join("\n") : code.code),
		[cut, open, lines, code.code],
	);
	return (
		<>
			<div className={styles.box} data-step-code={open ? "open" : cut ? "cut" : "whole"}>
				<CodeSnippet className={styles.snippet} data-language={code.language}>
					<CodeText code={shown} language={code.language} />
				</CodeSnippet>
			</div>
			{cut ? (
				<Button
					className={styles.toggle}
					hierarchy="tertiary"
					density="compact"
					iconEnd={open ? <ExpandLessIcon /> : <ExpandMoreIcon />}
					aria-expanded={open}
					onClick={() => setOpen(!open)}
				>
					{open ? t("showLess") : t("showMore")}
				</Button>
			) : null}
		</>
	);
}
