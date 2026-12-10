// The files plugin on the server: `Files { workspace, machine }` (`files-object.ts`), the download route
// (`download.ts`) and the upload route (`upload.ts`), all over a machine's host reached anew for each use
// (`places.ts`, `transfer.ts`), and the page's permission to show the pane's pictures.

import { contribute, defineFacet } from "@earendil-works/p4/v1";
import { Http } from "@earendil-works/p4/v1/server";
import { serveDownload } from "./download.ts";
import { serveFiles } from "./files-object.ts";
import { filesPlugin } from "./plugin.ts";
import { serveUpload } from "./upload.ts";

/**
 * What the page's CSP needs for the pane's pictures: the card shows a picture's bytes from a blob URL (`file-view.tsx`),
 * which `img-src 'self' data:` blocks. A blob URL holds bytes the page itself fetched; an `img` never runs them.
 */
const PICTURES_CSP: Readonly<Record<string, readonly string[]>> = { "img-src": ["blob:"] };

export default defineFacet((host) => {
	serveFiles(host);
	serveDownload(host);
	serveUpload(host);
	contribute(host, filesPlugin.id("page-pictures"), (self) => self.contribute(Http, { csp: PICTURES_CSP }));
});
