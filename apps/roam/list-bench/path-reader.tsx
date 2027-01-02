// In place of the transcript's `path-reader.tsx`: knows where the chat works `?delay` ms after the first rows, as the
// Files plugin does once the server answered: every inline path then turns from code into a chip.

import { useEffect } from "react";
import { FileMention } from "../plugins/files/file-mention.ts";
import type { PathMentions, Reader } from "../plugins/transcript/path-mentions.ts";
import { PARAMS } from "./params.ts";
import { mark } from "./record.ts";

const READER = {
	type: FileMention.name,
	reading: {
		place: (path: string) => ({
			subject: { machine: "bench", path: path.startsWith("/") ? path : `/home/mario/${path.replace(/^~\//, "")}` },
			label: (written: string) => written,
		}),
		check: async () => ({ kind: "none", searched: undefined, partial: false }),
	},
} as unknown as Reader;

export function ConversationPathReader({ paths }: { readonly paths: PathMentions }) {
	useEffect(() => {
		const timer = setTimeout(() => {
			mark("paths turn into chips");
			paths.setReader(READER);
		}, PARAMS.delay);
		return () => clearTimeout(timer);
	}, [paths]);
	return null;
}
