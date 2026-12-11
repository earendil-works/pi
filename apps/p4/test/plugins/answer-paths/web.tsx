// The answer paths probe's page side: its mention type reads an answer's paths (`PathReader`), naming each with a
// `known` folder at its start and nothing else, so a test sees which paths an answer draws as chips without a machine.
// Its folder's name comes before the files plugin's in plugin order, whose reader would be the first.

import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { DescriptionIcon } from "@earendil-works/p4/v1/web";
import { mentionType, type PathReaderProps } from "@earendil-works/p4/v1/web/mentions";
import { useEffect } from "react";
import { KnownPath, messages } from "./contract.ts";

export default defineFacet((_host, self) => {
	mentionType(self, KnownPath, { title: messages.message("paths"), Icon: DescriptionIcon, PathReader: KnownPaths });
	self.contribute(Translations, messages.translations);
});

/** Reports the probe's read once. */
function KnownPaths({ report }: PathReaderProps<{ readonly path: string }>) {
	useEffect(() => {
		report(read);
	}, [report]);
	return null;
}

/** A path with a `known` folder at its start names itself; any other nothing. */
async function read(path: string): Promise<{ readonly path: string } | undefined> {
	return /^(?:~\/|\/)?known\//.test(path) ? { path } : undefined;
}
