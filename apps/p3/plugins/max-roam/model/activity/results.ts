// What tools made for the person (an artifact, a sent file) and where it is: the addresses a call's `Result` links to.
// The chat gives the session's (the server's `/artifact` and `/download` routes, which authorize the viewer); the lab
// gives addresses of its own made-up content, so its results open as the chat's do.
import { createContext } from "react";

/** An artifact's version, as the artifact tool's result says it (`ArtifactInfo`). */
export type ResultArtifact = {
	readonly name: string;
	readonly title: string;
	readonly type: "html" | "svg" | "markdown" | "text";
	readonly version: number;
};

/** A file the agent sent for download, as the send_file tool's result says it (`DownloadInfo`). */
export type ResultFile = { readonly id: string; readonly name: string; readonly size: number };

/**
 * Where a result opens (`view`: shown, in a frame or a tab) and downloads. `source`: the artifact's own text, where a
 * frame may not load `view` (the lab's addresses are blobs, which the page's policy keeps out of frames): it is shown
 * from the text instead, without its scripts.
 */
export type ResultAddress = { readonly view: string; readonly download: string; readonly source?: string };

export type ResultLinks = {
	readonly artifact: (artifact: ResultArtifact) => ResultAddress;
	readonly file: (file: ResultFile) => ResultAddress;
};

/** The addresses of the transcript's results; none outside a transcript (a `Result` shows its card without links). */
export const ResultLinks = createContext<ResultLinks | undefined>(undefined);

/** The addresses of a session's results: the server's routes, for whoever may view the session. */
export function sessionResultLinks(session: string): ResultLinks {
	return {
		artifact: ({ name, version }) => {
			const query = new URLSearchParams({ session, name, version: String(version) });
			return { view: `/artifact?${query}`, download: `/artifact?${query}&download=1` };
		},
		// The route always says "download" (attachment); an image or a video still shows from it in the page.
		file: ({ id }) => {
			const address = `/download?${new URLSearchParams({ session, id })}`;
			return { view: address, download: address };
		},
	};
}

/** A size as a reader says it: 812 B, 14 KB, 1.2 MB. */
export function fileSize(bytes: number): string {
	if (bytes < 1000) return `${bytes} B`;
	const units = ["KB", "MB", "GB", "TB"];
	let value = bytes / 1000;
	let unit = 0;
	while (value >= 1000 && unit < units.length - 1) {
		value /= 1000;
		unit += 1;
	}
	return `${value < 10 ? value.toFixed(1).replace(/\.0$/, "") : Math.round(value)} ${units[unit]}`;
}

/** A file name's extension in capitals, as a kind ("PNG"), or "File". */
export function fileKind(name: string): string {
	const extension = /\.([a-z0-9]{1,8})$/i.exec(name)?.[1];
	return extension ? extension.toUpperCase() : "File";
}
