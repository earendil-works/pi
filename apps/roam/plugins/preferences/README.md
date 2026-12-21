# Preferences

Preferences are a person's own values (their theme, their language, the transcript's detail level, their keyboard
shortcuts), kept per person and following them to every browser they sign in on. This plugin stores them, checks each
write against the preference's declaration, and lists their controls in "Your settings".

## What it adds

- **Preferences**: one value per person and preference key, declared by the plugin that gives it meaning (named
  `<plugin>.<short>`, as `pi.chrome.theme`). Not things: no place, no roles; only the person themself reads and
  writes theirs.
- **Their rows in Your settings**: a plugin adds a preference's row (its title, an optional line under it, its value
  or control at the end, as on a Settings face) to the Preferences section, under a group heading.
- **Sections in Your settings**: a plugin adds an editor too big for a row as a section of its own, listed under
  "Your preferences" after Preferences (the keyboard shortcuts). With `group: "security"` in `preferenceSection`,
  it follows Sign-ins under "Sign-ins and security" instead (Connected apps).
- The choice row those preferences draw: the chosen value at its end, a press offering the others (a menu, a small
  sheet on a phone), a pick saved at once.

The preferences shipped today:

| Preference (its key, named by its plugin) | Where in Your settings |
| --- | --- |
| Theme (`pi.chrome.theme`): System, Light or Dark | Preferences, Appearance |
| Language (`pi.chrome.language`): the browser's, or one a plugin translates to | Preferences, Language and region |
| Detail level (`pi.transcript.detail`): how much of each turn the transcript shows | Preferences, Transcript |
| Keyboard shortcuts (`pi.commands.keys`) | a section of its own |

## For people

Open your settings (the account at the end of the title bar, or the command "Open your settings") and choose
Preferences: a pick in a row is saved at once and every page you have open follows it. A pick that can't be
saved says "Couldn't save your preference. Try again." under it.

## Rules

- Only a person has preferences: an agent or a session's worker can't hold or write them, and a person reads and
  writes only their own.
- A value is checked against its preference's schema and version when written; a refused one keeps the old value.
- No value stored means the preference's default. A value of a preference no installed plugin declares is kept and
  ignored, and counts again when its plugin returns.
- A preference whose meaning changes gets a new version with a migration; an older value goes through it when read,
  and one it can't take shows the default.

## More
The page-side extension points of this plugin and every other, with code: `pi:ui-extension-points`.

`pi:target-api` ("16. Preferences"); related plugins: `pi.chrome` (Your settings, theme and language),
`pi.transcript`, `pi.commands`.
