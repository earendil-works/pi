// A sheet of bubble wrap on the page: its poppers (colour, name, count) above, the bubbles in staggered rows, how many
// are left and the sound switch below. Every pop clicks, the caller's own louder; `data-bubble-*` hooks for tests.

import { Button } from "@earendil-works/elanor-react";
import { type PartyKey, partyKey } from "@earendil-works/p4/v1";
import { ErrorLine, type ThingViewProps, useAction, useMe, useMessages, usePeople } from "@earendil-works/p4/v1/web";
import { type CSSProperties, useEffect, useRef, useState } from "react";
import { BUBBLES, type SheetKind } from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./sheet.module.css";

/** What the view reads: its registration's `read` (`web.tsx`), there in `held.data` from the first render. */
export const SHEET_READ = ["sheet"] as const;

/** A sheet: its poppers, its bubbles, what is left. */
export function SheetScreen({ workspace, held }: ThingViewProps<typeof SheetKind, typeof SHEET_READ>) {
	const { sheet } = held.data;
	const play = held.can.play; // undefined without Play
	const action = useAction(held);
	const { t } = useMessages(messages);
	const me = useMe();
	const mine = me === undefined ? undefined : partyKey(me);
	const people = usePeople(workspace);
	const [sound, setSound] = useState(true);
	const popped = new Map(sheet.pops.map((one) => [one.bubble, one.by]));
	const left = BUBBLES - sheet.pops.length;
	// A click for every pop since the last render that saw the sheet: not for those there when it opened.
	const heard = useRef({ round: sheet.round, pops: sheet.pops.length });
	useEffect(() => {
		const before = heard.current.round === sheet.round ? heard.current.pops : 0;
		heard.current = { round: sheet.round, pops: sheet.pops.length };
		if (!sound) {
			return;
		}
		for (const one of sheet.pops.slice(before)) {
			click({ gain: one.by === mine ? 0.9 : 0.4 });
		}
	}, [sheet, sound, mine]);

	/** A popper's name: theirs on the Share list, else who they are. */
	function nameOf(by: PartyKey) {
		const row = people.kind === "ready" ? people.rows.find((one) => one.partyKey === by) : undefined;
		const name = row?.name ?? (by.startsWith("agent/") ? t("agent") : t("someone"));
		return by === mine ? t("you", name) : name;
	}

	return (
		<div className={styles.sheet}>
			<header className={styles.head}>
				<div className={styles.people}>
					{[...sheet.counts]
						.sort((a, b) => b.count - a.count)
						.map((one) => (
							<span
								key={one.by}
								className={styles.who}
								style={{ "--c": colourOf(one.by) } as CSSProperties}
								data-bubble-popper={one.by}
							>
								<i />
								<span>{nameOf(one.by)}</span>
								<b>{one.count}</b>
							</span>
						))}
				</div>
				{play !== undefined && (
					<Button hierarchy="tertiary" data-bubble-fresh onClick={() => action.run((ctx) => play.fresh(ctx))}>
						{t("fresh")}
					</Button>
				)}
			</header>
			<div className={styles.film} style={CRINKLES}>
				{Array.from({ length: BUBBLES }, (_, bubble) => {
					const by = popped.get(bubble);
					return (
						<button
							// A new sheet is new bubbles: their burst plays again as each is popped.
							key={`${sheet.round}:${bubble}`}
							type="button"
							className={styles.bubble}
							aria-label={t("bubble", bubble + 1)}
							data-bubble={bubble}
							data-popped={by !== undefined}
							disabled={by !== undefined}
							style={
								{
									"--c": by === undefined ? undefined : colourOf(by),
									"--r": `${(bubble * 137) % 360}deg`,
								} as CSSProperties
							}
							onClick={
								play === undefined
									? undefined
									: () => {
											navigator.vibrate?.(12);
											void action.overlap((ctx) => play.pop({ bubble }, ctx));
										}
							}
						/>
					);
				})}
			</div>
			<footer className={styles.foot}>
				<span data-bubble-left={left}>{left === 0 ? t("allPopped") : t("left", left, BUBBLES)}</span>
				<Button hierarchy="tertiary" onClick={() => setSound(!sound)}>
					{sound ? t("soundOn") : t("soundOff")}
				</Button>
			</footer>
			<ErrorLine text={action.error} />
		</div>
	);
}

/**
 * A popped bubble's crinkles, soft wavy folds catching the light (its background), as a custom property: the CSS
 * bundler would take a `url()` in the stylesheet for a module to import.
 */
const CRINKLE_SVG = encodeURIComponent(
	"<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><filter id='s'><feGaussianBlur stdDeviation='3.5'/></filter><filter id='b'><feGaussianBlur stdDeviation='1'/></filter><g fill='white' filter='url(#s)'><polygon points='26,18 54,22 48,36 24,32' fill-opacity='.4'/><polygon points='56,42 78,46 72,60 52,56' fill-opacity='.3'/><polygon points='26,66 48,68 40,84' fill-opacity='.25'/><polygon points='66,70 82,66 78,80' fill-opacity='.2'/></g><g fill='none' stroke-linecap='round' filter='url(#b)'><path d='M16 44C30 35 44 50 58 40S80 32 88 44' stroke='black' stroke-width='1.6' stroke-opacity='0.35'/><path d='M40 14C46 30 34 42 44 54' stroke='black' stroke-width='1.2' stroke-opacity='0.3'/><path d='M20 67C32 60 40 72 52 64' stroke='black' stroke-width='1.2' stroke-opacity='0.3'/><circle cx='50' cy='50' r='45.5' stroke='white' stroke-width='2.5' stroke-opacity='.45'/><path d='M14 34A40 40 0 0 1 66 8' stroke='white' stroke-width='4.5' stroke-opacity='.6'/><path d='M88 62A40 40 0 0 1 50 93' stroke='white' stroke-width='3.5' stroke-opacity='.4'/><path d='M14 40C30 30 44 46 58 36S80 28 88 40' stroke='white' stroke-width='2.2' stroke-opacity='0.7'/><path d='M18 63C30 55 40 68 52 60S72 52 84 66' stroke='white' stroke-width='1.8' stroke-opacity='0.5'/><path d='M36 12C42 28 30 40 40 52S36 70 44 86' stroke='white' stroke-width='1.6' stroke-opacity='0.45'/><path d='M64 14C58 28 70 40 62 54' stroke='white' stroke-width='1.6' stroke-opacity='0.4'/><path d='M24 24L42 35' stroke='white' stroke-width='1.4' stroke-opacity='0.55'/><path d='M56 70L78 80' stroke='white' stroke-width='1.4' stroke-opacity='0.5'/><path d='M70 22C74 30 80 32 88 30' stroke='white' stroke-width='1.2' stroke-opacity='0.45'/><path d='M22 80C30 74 34 78 40 72' stroke='white' stroke-width='1.2' stroke-opacity='0.4'/></g></svg>",
);

const CRINKLES = {
	"--crinkles": `url("data:image/svg+xml,${CRINKLE_SVG}")`,
} as CSSProperties;

/** One colour per popper, the same on every device. */
function colourOf(by: PartyKey) {
	let hash = 0;
	for (const char of by) {
		hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
	}
	return `hsl(${hash % 360} 90% 64%)`;
}

/** The page's one audio context, made at the first click (a browser allows sound only after a gesture). */
let audio: AudioContext | undefined;

/** A pop's click: a short burst of noise, falling fast, through a band at a pitch of its own. */
function click({ gain }: { gain: number }) {
	audio ??= new AudioContext();
	if (audio.state === "suspended") {
		void audio.resume();
	}
	const length = Math.floor(audio.sampleRate * 0.08);
	const buffer = audio.createBuffer(1, length, audio.sampleRate);
	const data = buffer.getChannelData(0);
	for (let index = 0; index < length; index += 1) {
		data[index] = (Math.random() * 2 - 1) * (1 - index / length) ** 4;
	}
	const source = audio.createBufferSource();
	source.buffer = buffer;
	const band = audio.createBiquadFilter();
	band.type = "bandpass";
	band.frequency.value = 900 + Math.random() * 1400;
	band.Q.value = 1.2;
	const volume = audio.createGain();
	volume.gain.value = gain;
	source.connect(band).connect(volume).connect(audio.destination);
	source.start();
}
