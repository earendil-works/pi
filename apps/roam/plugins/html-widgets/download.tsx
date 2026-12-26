// The files a framed widget asks to save (`pi.download`): the frame's sandbox lets it download nothing, so the page asks
// the person, one question at a time, and only their Save starts the download, from the page. The file's content never
// runs on the Pi's origin: it is saved as bytes of no type through a download link, never opened. The question goes
// with the frame that asked it.

import { ConfirmSheet, useMessages } from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useCallback, useRef, useState } from "react";
import { messages } from "./messages.ts";
import type { DownloadAnswer } from "./own.ts";
import styles from "./widgets.module.css";

/** A file a frame asks to save: its bytes, the name it gets, and what tells the frame the outcome. */
export type DownloadAsk = {
	readonly file: Blob;
	readonly name: string;
	readonly answer: (answer: DownloadAnswer) => void;
};

/** How long a saved file's address stays: a browser may read a large file, or ask the person first, after the click. */
const ADDRESS_MS = 10 * 60_000;

/**
 * A frame's downloads: `ask` puts the question to the person (refused while one is open), and `question` is it, drawn
 * beside the frame: a frame that goes takes it along, which ends it as Cancel does.
 */
export function useDownloads(): { readonly ask: (ask: DownloadAsk) => void; readonly question: ReactNode } {
	const [asked, setAsked] = useState<DownloadAsk>();
	// The question open now, known at once: two asks may come before the first is drawn.
	const open = useRef<DownloadAsk>(undefined);
	const ask = useCallback((ask: DownloadAsk) => {
		if (open.current !== undefined) {
			ask.answer({ ok: false, error: "pi.download: another file waits for the person's answer" });
			return;
		}
		open.current = ask;
		setAsked(ask);
	}, []);
	const ended = (saved: boolean) => {
		open.current?.answer({ ok: true, saved });
		open.current = undefined;
		setAsked(undefined);
	};
	return { ask, question: asked === undefined ? null : <DownloadQuestion ask={asked} onEnd={ended} /> };
}

/** The question: the file's name and size, Cancel and Save; `onEnd` once it closed, with whether the file was saved. */
function DownloadQuestion({
	ask: { file, name },
	onEnd,
}: {
	readonly ask: DownloadAsk;
	readonly onEnd: (saved: boolean) => void;
}) {
	const { t } = useMessages(messages);
	const saved = useRef(false);
	return (
		<ConfirmSheet
			act={t("downloadAct")}
			danger={false}
			data={{ "data-html-widgets-download": "" }}
			onClose={() => onEnd(saved.current)}
			onConfirm={async () => {
				save(file, name);
				saved.current = true;
			}}
			text={t("downloadText")}
			title={t("downloadTitle")}
		>
			<p className={styles.download}>
				{/* Left to right and apart from the rest, so the extension shows at its end whatever the name's script. */}
				<bdi className={styles.downloadName} dir="ltr">
					{name}
				</bdi>
				<span className={styles.downloadSize}>{t("downloadSize", file.size)}</span>
			</p>
		</ConfirmSheet>
	);
}

/** Saves `file` as `name` through a download link: the page stays, and nothing opens it. */
function save(file: Blob, name: string): void {
	const url = URL.createObjectURL(file.slice(0, file.size, "application/octet-stream"));
	const link = document.createElement("a");
	link.href = url;
	link.download = name;
	link.click();
	// The browser's own function: the timer keeps nothing of this plugin's code.
	setTimeout(URL.revokeObjectURL, ADDRESS_MS, url);
}
