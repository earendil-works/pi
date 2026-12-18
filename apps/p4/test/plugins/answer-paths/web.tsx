// A path reader for answer-chip tests without a machine. In plugin order it precedes the files plugin's reader.

import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { DescriptionIcon } from "@earendil-works/p4/v1/web";
import { mentionType, type PathReaderProps, type PathReading } from "@earendil-works/p4/v1/web/mentions";
import { useEffect } from "react";
import { KnownPath, messages } from "./contract.ts";

export default defineFacet((_host, self) => {
	mentionType(self, KnownPath, { title: messages.message("paths"), icon: DescriptionIcon, pathReader: KnownPaths });
	self.contribute(Translations, messages.translations);
});

function KnownPaths({ report }: PathReaderProps<{ readonly path: string }>) {
	useEffect(() => {
		report(reading);
	}, [report]);
	return null;
}

/** A chip labelled by the words that wrote its path. */
const asWritten = (written: string) => written;

/** Places and checks only paths under `known/` (full, from home, or relative). */
const reading: PathReading<{ readonly path: string }> = {
	place: (path) => (/^(?:~\/|\/)?known\//.test(path) ? { subject: { path }, label: asWritten } : undefined),
	check: async (path) =>
		/^(?:~\/|\/)?known\//.test(path)
			? { kind: "found", subject: { path }, label: asWritten }
			: { kind: "none", searched: undefined, partial: false },
};
