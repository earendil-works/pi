// The first screen's control: the two tracks to walk, craft (guided) and coding (hands-on), each a choice with what it
// does, where the reference had "Let's add things to it"; a choice opens that track where its owner left it
// (`moves.choose`). The lockup, "This is your Pi." and the entrance are the shell's head.

import { ChoiceRow, RowList, ShapesIcon, TerminalIcon, useMessages } from "@earendil-works/p4/v1/web";
import type { ComponentType } from "react";
import { messages } from "../messages.ts";
import type { StepProps } from "../step-props.ts";
import type { Track } from "../steps.ts";
import styles from "./global-steps.module.css";

/** The tracks, in the order offered (craft first: the lighter one), with their words and icons. */
const TRACKS: readonly {
	readonly track: Track;
	readonly title: "trackCraft" | "trackCoding";
	readonly why: "trackCraftWhy" | "trackCodingWhy";
	readonly Icon: ComponentType;
}[] = [
	{ track: "craft", title: "trackCraft", why: "trackCraftWhy", Icon: ShapesIcon },
	{ track: "coding", title: "trackCoding", why: "trackCodingWhy", Icon: TerminalIcon },
];

/** The first screen's control (see the file's head). */
export function LogoStep({ moves }: StepProps) {
	const { t } = useMessages(messages);
	return (
		<fieldset aria-label={t("tracks")} className={styles.tracks}>
			<RowList data={{ "data-tour-tracks": "" }}>
				{TRACKS.map(({ track, title, why, Icon }) => (
					<ChoiceRow
						data={{ "data-tour-track": track }}
						description={t(why)}
						Icon={Icon}
						key={track}
						name={t(title)}
						onChoose={() => moves.choose(track)}
					/>
				))}
			</RowList>
		</fieldset>
	);
}
