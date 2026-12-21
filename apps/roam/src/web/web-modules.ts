// The host packages a web facet gets from its page (`KINDS.web`): the page's own instances, given to every page script.

import * as BaseUiAccordion from "@base-ui/react/accordion";
import * as BaseUiAutocomplete from "@base-ui/react/autocomplete";
import * as BaseUiButton from "@base-ui/react/button";
import * as BaseUiCollapsible from "@base-ui/react/collapsible";
import * as BaseUiContextMenu from "@base-ui/react/context-menu";
import * as BaseUiPopover from "@base-ui/react/popover";
import * as BaseUiTooltip from "@base-ui/react/tooltip";
import * as ElanorMarkdownCore from "@earendil-works/elanor-markdown/core";
import * as ElanorMarkdown from "@earendil-works/elanor-markdown/react";
import * as Elanor from "@earendil-works/elanor-react";
import * as v1 from "@earendil-works/pi-roam/v1";
import * as v1web from "@earendil-works/pi-roam/v1/web";
import * as v1webKit from "@earendil-works/pi-roam/v1/web/kit";
import * as Marked from "marked";
import * as React from "react";
import * as jsx from "react/jsx-runtime";
import * as ReactDom from "react-dom";
import * as ReactDomClient from "react-dom/client";
import type { KINDS } from "../app.ts";

/** Exactly the web kind's host packages (`KINDS.web`): one missing or one more fails the type check. */
export const WEB_MODULES = {
	"@earendil-works/pi-roam/v1": v1,
	"@earendil-works/pi-roam/v1/web": v1web,
	"@earendil-works/pi-roam/v1/web/kit": v1webKit,
	react: React,
	"react/jsx-runtime": jsx,
	"react-dom": ReactDom,
	"react-dom/client": ReactDomClient,
	"@earendil-works/elanor-react": Elanor,
	marked: Marked,
	"@earendil-works/elanor-markdown/core": ElanorMarkdownCore,
	"@earendil-works/elanor-markdown/react": ElanorMarkdown,
	"@base-ui/react/accordion": BaseUiAccordion,
	"@base-ui/react/autocomplete": BaseUiAutocomplete,
	"@base-ui/react/button": BaseUiButton,
	"@base-ui/react/collapsible": BaseUiCollapsible,
	"@base-ui/react/context-menu": BaseUiContextMenu,
	"@base-ui/react/popover": BaseUiPopover,
	"@base-ui/react/tooltip": BaseUiTooltip,
} satisfies Record<(typeof KINDS.web.hostPackages)[number], object>;
