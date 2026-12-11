// A path reader for answer-chip tests without a machine. In plugin order it precedes the files plugin's reader.

import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { DescriptionIcon } from "@earendil-works/p4/v1/web";
import { mentionType, type PathReaderProps } from "@earendil-works/p4/v1/web/mentions";
import { useEffect } from "react";
import { KnownPath, messages } from "./contract.ts";

export default defineFacet((_host, self) => {
	mentionType(self, KnownPath, { title: messages.message("paths"), Icon: DescriptionIcon, PathReader: KnownPaths });
	self.contribute(Translations, messages.translations);
});

function KnownPaths({ report }: PathReaderProps<{ readonly path: string }>) {
	useEffect(() => {
		report(read);
	}, [report]);
	return null;
}

async function read(path: string): Promise<{ readonly path: string } | undefined> {
	return /^(?:~\/|\/)?known\//.test(path) ? { path } : undefined;
}
