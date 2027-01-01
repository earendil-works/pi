// A test plugin with full pages of its own (`/x/roam-test-own-pages/…`), leading from one to the next in every way a
// page can, by absolute addresses as a plugin writes them (`test/app-window.test.ts`): links, `location`, a form, a
// redirect its route answers, a new window, a download, a frame.
// roam-test: keeps no state

import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { Http, type HttpRequest, type HttpResponse } from "@earendil-works/pi-roam/v1/server";

const AT = "/x/roam-test-own-pages";

/** A page named `name`: what leads on, each by its id. A form's post needs the page to send its origin. */
function page({ nonce }: HttpRequest, name: string): HttpResponse {
	return {
		kind: "html",
		body: [
			"<!doctype html>",
			`<meta name="viewport" content="width=device-width"><meta name="referrer" content="same-origin">`,
			`<title>${name}</title><h1>${name}</h1>`,
			`<a id="relative" href="next?by=relative">relative</a> <a id="absolute" href="${AT}/next?by=absolute">absolute</a>`,
			`<a id="redirect" href="${AT}/go">redirect</a> <a id="home" href="/">home</a>`,
			`<a id="blank" target="_blank" rel="noopener" href="${AT}/next?by=blank">blank</a>`,
			`<a id="download" href="${AT}/file">download</a> <button id="assign">assign</button> <button id="push">push</button>`,
			`<form method="post" action="${AT}/post"><input name="a" value="1"><button id="post">post</button></form>`,
			`<iframe src="${AT}/framed"></iframe>`,
			`<script nonce="${nonce}">`,
			`document.getElementById("assign").onclick = () => location.assign("${AT}/next?by=assign");`,
			`document.getElementById("push").onclick = () => history.pushState(null, "", "${AT}/next?by=push");`,
			"</script>",
		].join("\n"),
	};
}

/** A public page of a name of its own. */
const shown = (name: string) => ({
	public: true as const,
	page: true as const,
	handler: async (request: HttpRequest) => page(request, name),
});

export default defineFacet((host) => {
	contribute(host, "roam-test-own-pages.pages", (self) => {
		self.contribute(Http, {
			framers: ["'self'"],
			csp: { "frame-src": ["'self'"] },
			routes: {
				[`GET ${AT}/`]: shown("start"),
				[`GET ${AT}/next`]: shown("next"),
				[`GET ${AT}/done`]: shown("done"),
				[`GET ${AT}/framed`]: {
					public: true,
					handler: async () => ({ kind: "html", body: "<!doctype html><title>framed</title><p>framed" }),
				},
				[`GET ${AT}/file`]: {
					public: true,
					handler: async () => ({
						kind: "bytes",
						mime: "text/plain",
						download: "own-pages.txt",
						size: 4,
						read: async (offset, length) => Buffer.from("text").subarray(offset, offset + length),
					}),
				},
				[`GET ${AT}/go`]: {
					public: true,
					page: true,
					handler: async () => ({ kind: "redirect", to: `${AT}/done?by=redirect` }),
				},
				[`POST ${AT}/post`]: {
					public: true,
					handler: async (request) => {
						const chunks: Uint8Array[] = [];
						for await (const chunk of request.body()) chunks.push(chunk);
						const body = Buffer.concat(chunks).toString();
						return { kind: "redirect", status: 303, to: `${AT}/done?by=post&${body}` };
					},
				},
			},
		});
	});
});
