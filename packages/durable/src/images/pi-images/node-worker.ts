// The worker thread of `createNodePiImages()`: pi-images prepares images here, off the caller's event loop. The
// instance stays as long as the thread: the host's idle exit is the one clock, so no timer of the thread's own drops
// it between images the host still sends.
import { serveImages } from "../thread.ts";
import { installedPiImages } from "./installed.ts";

serveImages(installedPiImages({ kind: "thread" }));
