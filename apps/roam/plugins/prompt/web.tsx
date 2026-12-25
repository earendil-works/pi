// The prompt plugin's web facet: its kinds' page entries and Settings parts, the skill `@` source, the `/` completion.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import {
	BuildIcon,
	CheckRow,
	DescriptionIcon,
	DraftIcon,
	EditSquareIcon,
	thingPage,
} from "@earendil-works/pi-roam/v1/web";
import { switchesPage } from "@earendil-works/pi-roam/v1/web/harness";
import { AgentsFilesMake, AgentsFilesSettings, FILE_SWITCHES } from "./agents-files-form.tsx";
import {
	AgentsFilesKind,
	INSTRUCTIONS_SWITCHES,
	InstructionsKind,
	InstructionsToolsKind,
	SkillsKind,
	TemplatesKind,
} from "./contract.ts";
import { InstructionsMake } from "./instructions-make.tsx";
import { InstructionsSettings } from "./instructions-settings.tsx";
import { messages } from "./messages.ts";
import { skillMentionPage } from "./skill-mention-web.tsx";
import { SkillsMake, SkillsSettings } from "./skills-form.tsx";
import { SWITCHES } from "./switches-form.tsx";
import { templateCompletion } from "./template-completion.tsx";
import { TemplatesMake, TemplatesSettings } from "./templates-form.tsx";

export default defineFacet((_host, self) => {
	thingPage(self, InstructionsKind, {
		title: messages.message("kindTitle"),
		icon: EditSquareIcon,
		views: [],
		configuration: true,
		make: { component: InstructionsMake },
		settings: { component: InstructionsSettings },
	});
	thingPage(self, AgentsFilesKind, {
		title: messages.message("agentsFilesTitle"),
		icon: DescriptionIcon,
		views: [],
		configuration: true,
		make: { component: AgentsFilesMake },
		settings: { component: AgentsFilesSettings, read: FILE_SWITCHES },
		hiddenLine: messages.message("agentsFilesHidden"),
	});
	thingPage(self, SkillsKind, {
		title: messages.message("skillsTitle"),
		icon: BuildIcon,
		views: [],
		configuration: true,
		make: { component: SkillsMake },
		settings: { component: SkillsSettings, read: SWITCHES },
		hiddenLine: messages.message("skillsHidden"),
	});
	thingPage(self, TemplatesKind, {
		title: messages.message("templatesTitle"),
		icon: DraftIcon,
		views: [],
		configuration: true,
		make: { component: TemplatesMake },
		settings: { component: TemplatesSettings, read: SWITCHES },
		hiddenLine: messages.message("templatesHidden"),
	});
	skillMentionPage(self);
	templateCompletion(self);
	self.contribute(Translations, messages.translations);
	switchesPage(self, InstructionsToolsKind, {
		makeRow: CheckRow,
		title: messages.message("instructionsToolsTitle"),
		icon: EditSquareIcon,
		switches: INSTRUCTIONS_SWITCHES,
		note: messages.message("instructionsToolsNote"),
		hiddenLine: messages.message("instructionsToolsHidden"),
		labels: {
			read: { label: messages.message("instructionsToolRead") },
			write: { label: messages.message("instructionsToolWrite"), line: messages.message("instructionsToolAdmin") },
			make: { label: messages.message("instructionsToolMake"), line: messages.message("instructionsToolAdmin") },
		},
	});
});
