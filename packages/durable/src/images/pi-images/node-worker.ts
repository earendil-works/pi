// The worker thread of `createNodePiImages()`: pi-images prepares images here, off the caller's event loop.
import { serveImages } from "../thread.ts";
import { createNodePiImages } from "./node.ts";

serveImages(await createNodePiImages({ worker: false }));
