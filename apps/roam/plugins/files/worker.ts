// The files plugin on a session's worker: the `file` mention type's worker side (`file-expansion.ts`): a mentioned file
// or folder read as the conversation's tools would read it.

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { fileMentionWorker } from "./file-expansion.ts";

export default defineFacet((_host, self) => {
	fileMentionWorker(self);
});
