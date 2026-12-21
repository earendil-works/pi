// The lines under the first run's floor (`Caption`): while a provider is chosen, what is being added and, a moment
// later, the things Global already holds, each name a button tied to its square (pointing at, focusing or tapping
// either marks both in blue); once one landed, what was added and that everything below inherits it. Each line has a
// swatch: the slot's, a thing's, or the provider's mark. The caption is a polite live region, so each change is read.

import type { KindName, ThingId } from "@earendil-works/p4/v1";
import { useMessages } from "@earendil-works/p4/v1/web";
import type { ReactNode, Ref } from "react";
import styles from "./caption.module.css";
import type { GlobalThing } from "./global-things.ts";
import { messages } from "./messages.ts";
import { Mark } from "./provider-mark.tsx";
import { slot, slotted } from "./slots.ts";

/** What the caption says (see the file's head); `others` hides the second line until its moment. */
export type CaptionLine =
	| { readonly kind: "adding"; readonly named: readonly GlobalThing[]; readonly others: boolean }
	| { readonly kind: "added"; readonly name: string; readonly mark: KindName };

/** What the caption takes (see `Caption`). */
export type CaptionProps = {
	readonly line: CaptionLine;
	readonly hot: ThingId | undefined;
	readonly onHot: (thing: ThingId | undefined) => void;
	readonly captionRef?: Ref<HTMLDivElement>;
	readonly othersRef?: Ref<HTMLDivElement>;
};

/** The caption (see the file's head). */
export function Caption({ line, hot, onHot, captionRef, othersRef }: CaptionProps) {
	const { t } = useMessages(messages);
	return (
		<div aria-live="polite" className={styles.caption} data-caption={line.kind} ref={captionRef}>
			{line.kind === "adding" ? (
				<>
					<div className={styles.key}>
						<span aria-hidden="true" className={styles.slotKey} />
						<p>
							<b>{t("addingProvider")}</b>
						</p>
					</div>
					<div className={styles.key} data-others="" hidden={!line.others} ref={othersRef}>
						<span aria-hidden="true" className={styles.swatch} />
						<p>
							<OthersLine hot={hot} named={line.named} onHot={onHot} />
						</p>
					</div>
				</>
			) : (
				<div className={styles.key}>
					<span aria-hidden="true" className={styles.markKey}>
						<Mark kind={line.mark} name={line.name} />
					</span>
					<p>
						<AddedLine name={line.name} />
					</p>
				</div>
			)}
		</div>
	);
}

/** What was added (`addedLine`), its name in bold where the reader's language puts it. */
function AddedLine({ name }: { readonly name: string }) {
	const { t } = useMessages(messages);
	return slotted(t("addedLine", slot(0))).map((part) =>
		part.kind === "text" ? part.text : <b key={part.index}>{name}</b>,
	);
}

/** The punctuation right after a name (a comma, a full stop, 、): it stays on the name's line. */
const TRAILING = /^\p{Po}*/u;

/**
 * The things Global already holds, in the order and with the joins of the reader's language (`othersLine`), each name
 * a button tied to its square; the line breaks only between names, never before the punctuation after one.
 */
function OthersLine({
	named,
	hot,
	onHot,
}: {
	readonly named: readonly GlobalThing[];
	readonly hot: ThingId | undefined;
	readonly onHot: (thing: ThingId | undefined) => void;
}) {
	const { t } = useMessages(messages);
	const marks = named.map((_, index) => slot(index));
	const parts = slotted(t("othersLine", marks));
	const shown: ReactNode[] = [];
	// The punctuation glued to the name before it, left out of the words that follow.
	let glued = "";
	for (const [at, part] of parts.entries()) {
		const next = parts[at + 1];
		if (part.kind === "text") {
			shown.push(part.text.slice(glued.length));
			glued = "";
			continue;
		}
		const thing = named[part.index];
		if (thing === undefined) continue;
		glued = next?.kind === "text" ? (TRAILING.exec(next.text)?.[0] ?? "") : "";
		shown.push(
			<span className={styles.nobreak} key={thing.thing}>
				<button
					aria-label={t("showInGlobal", thing.name)}
					className={styles.named}
					data-hot={hot === thing.thing ? "" : undefined}
					onBlur={() => onHot(undefined)}
					onClick={() => onHot(thing.thing)}
					onFocus={() => onHot(thing.thing)}
					onPointerEnter={() => onHot(thing.thing)}
					onPointerLeave={(event) => event.pointerType === "touch" || onHot(undefined)}
					type="button"
				>
					{thing.name}
				</button>
				{glued}
			</span>,
		);
	}
	return shown;
}
