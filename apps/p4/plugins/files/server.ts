// The files plugin on the server: `Files { workspace, machine }` (`files-object.ts`), the download route
// (`download.ts`) and the upload route (`upload.ts`), all over a machine's host reached anew for each use
// (`places.ts`, `transfer.ts`).

import { defineFacet } from "@earendil-works/p4/v1";
import { serveDownload } from "./download.ts";
import { serveFiles } from "./files-object.ts";
import { serveUpload } from "./upload.ts";

export default defineFacet((host) => {
	serveFiles(host);
	serveDownload(host);
	serveUpload(host);
});
