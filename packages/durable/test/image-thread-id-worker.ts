// A worker file for images-thread.test.ts: it answers every image with its own thread ID as the data.
import { threadId } from "node:worker_threads";
import { serveImages } from "../src/images/thread.ts";

serveImages({ prepare: async (_bytes, mimeType) => ({ data: String(threadId), mimeType }) });
