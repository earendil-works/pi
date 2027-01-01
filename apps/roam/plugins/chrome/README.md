# Page frame

The chrome is the frame around every page: the title bar with its statuses and your account, the ways to switch apps,
your own settings (profile, preferences, sign-ins, Sign out), and for owners the Plugins page and the Policy page. It
also gives the page its theme, language and text size.

## What it adds

- **The title bar**: the window's one top row, the same for every app. The page's items (an app's controls) come
  first, with ⋯ for those that don't fit, then the page's title, then the chrome's end items: the owner's Plugins link,
  the page's connection status and the account. An amber cloud means “Connecting…”, a red crossed-out cloud means
  “Offline”. Neither is a button. Desktop shows the label beside the cloud; phones show just the icon. Both announce
  the status to screen readers. Once connected, the cloud disappears. In the phone bar shared with
  Radius, the title gives way to the machine switcher. The menu on the right opens Home, Profile and, in Coding,
  Inbox. The Plugins link stays in the bar. If even the folded page controls won't fit beside the menu, the
  controls and statuses move to a second row.
- **The title bar's look as a token** (`TitleBarView`, `/v1/web/chrome`): a plugin replaces it over the bar's model
  (the page's items by id, the title's place, the Plugins chip, the connection and the account), moving or leaving
  out any of them; `TitleBarItem` takes an `id` for that.
- **The corner button**: over a view that takes the whole page, a button no view covers, with Home, the apps and your
  settings (on a phone, the apps sheet).
- **Your settings** (the modal route `pi.chrome.me`, `?modal=pi.chrome.me/<section>`): drawn over whatever page shows,
  only for you. Sections: Profile; Preferences and the sections plugins add under "Your preferences" (Keyboard
  shortcuts); Add to home screen or Open Pi as an app, Sign in another device and Sign-ins; and Sign out.
- **The app tiles** (`AppTiles`): links to the other listed apps, each opening the shown place in that app. An app
  that can't show the place offers them as ways on.
- **The Plugins app** (`pi.chrome.plugins`, `/?app=pi.chrome.plugins`, unlisted): the owner's Plugins page, a view per
  plugin, and the Policy page.
- **Preferences**: Theme (`pi.chrome.theme`) and Language (`pi.chrome.language`); the page's language follows the
  latter.
- **Commands** (in the command menu): Theme, Language, Open your settings, Home, Sign out, Switch app…, Bigger text
  (`mod+=`), Smaller text (`mod+-`), Actual text size (`mod+0`); for an owner Plugins, Apply plugin changes and Restart
  server.

## For people

- **Your account** opens your settings. In the shared phone bar, choose Profile and use the back arrow to see
  all settings. Elsewhere, choose the account at the end of the title bar:
  - **Profile**: your name (rename yourself in place where you may), your role and your groups.
  - **Preferences**: Theme (System, Light, Dark) under Appearance, Language (the browser's, or an installed
    translation) under Language and region, and other plugins' rows. An owner also sets Start app under This Pi: the
    app everyone lands on by default.
  - **Add to home screen** (phones) or **Open Pi as an app** (computers): Pi with an icon and a window of its own. On
    Android and in Chrome and Edge the button opens the browser's own prompt, else a line says where its menu has it; you
    stay signed in. On an iPhone or iPad it leads to the steps, and the new icon signs itself in (the sign-in
    plugin's). Not offered where Pi is an app already, in the desktop apps and the Radius shell, and in a browser that
    can't (Firefox on a computer, Safari on a Mac). Global's Settings has the same row under You.
  - **Sign in another device**: a one-time link for you, made as it opens, with Copy and a QR code (the sign-in
    plugin's); **Make a new link** replaces it. On a Pi with no host name the other ways come first (its page in
    Radius, adding a host name), and a link for another browser on this device is made only on a press.
  - **Sign-ins**: every browser and device signed in as you, when each was last used; Sign out of any of them.
  - **Sign out** of this browser. Not offered in the desktop apps or the Radius shell, which keep the page signed in.
- **Switch app**: the command menu's Switch app… or the corner button's menu moves the place shown into another app.
- **Text size**: Bigger text, Smaller text and Actual text size scale the page as a zoom does, kept per device.
- **Plugins** (owners): open them from the title bar's status link, This Pi → Plugins in Pi's Settings, the command menu or the
  corner button. The link with a left chevron names the page above: Home, Plugins or the plugin itself.
  - The link shows the first that applies: plugins failed, Device policy has a problem, Restart needed, plugins changed,
    plugin updates. On a desktop it shows the status icon and label. On a phone it shows the icon and, for changes or
    updates, a count (9+ above nine). The accessible name always gives the full status, including the exact count.
  - The top is Apply's and Restart's: Apply delivers pending changes; Restart (only where a supervisor runs the server,
    `pi-roam start`) restarts it after base files or device policy changed. "What changed" and "Restart needed" open
    one sheet listing each plugin an Apply would take and why (files changed, dependencies to install, turning on or
    off, new version installed), and the base files or device policy change a restart loads.
  - Add and update (Add plugin, the update checks, Update all) comes before the groups: Yours (your folders and what
    was installed from npm or git, its line naming the source) and Earendil, failed first. A switch turns a plugin on or off, offering to switch the plugins it needs or that need it too.
  - A plugin's view (its ⋯): state, version, origin, why it is refused, its warnings, what it needs, failures per host,
    its folder, Check again, its README, Changelog and topics, and its Source section (Update, Retry, Remove, What's
    new).
  - Add plugin: an npm package (`npm:…`), a git repository (`git:…` or a URL) or a folder on the server's machine;
    Look up previews it without running anything, with what comes with it (the plugins it requires that say where they
    come from), then Install installs all of it or nothing, turning on what it requires that is off. An update that
    needs more plugins, updates another or takes one away shows the same list and asks once; any other is one press.
    A plugin's page says what it needs and lacks, with Install for a missing one whose source it knows.
  - Check for updates, and Check automatically.
- **Policy** (owners, This Pi → Policy): what the config files' `kinds` entries do, read only: per layer (device
  policy, then this Pi's `pi.json`) the file, its problems, each entry's values and locks and how they apply, and its
  restrictions.

## Rules

- Your settings are yours alone; the Plugins and Policy pages are owners' only: anyone else holds nothing there.
- A plugin's switch can be locked: required by another plugin, by the device policy, or always on.
- Removing a plugin source stops its plugins and keeps their data; a source listed in `pi.json` or by device policy is
  removed by editing that file.
- An installed plugin's server code runs on the server's machine with access to all of this Pi's data (Add plugin
  says so before Install).
- The theme this browser saw last is kept on the device, so a page draws it before its connection answers; the saved
  preference replaces it. The text size is kept per device too.
- If the chrome fails to load, the page shows a notice instead: `pi-roam status` and the server's log say what failed;
  fix it, `pi-roam apply`, reload.
- Planned for the title bar:
  [ERNDL-1749 p4 title bar: follow-ups and open points](https://linear.app/earendil/issue/ERNDL-1749).

## Configuration

In this Pi's `pi.json`, under `plugins`:

- `sources`: plugin sources to install (a relative folder is read from the file's folder); shown as "Listed in
  pi.json" on the Plugins page.
- `on`, `off`: plugins switched on or off by the file ("Set in pi.json").
- `updateChecks`: whether sources are checked for updates; when set, the page's Check automatically follows it.

The device policy may require, deny or restrict plugins and sources; the Plugins page names it where it does.

## More
The page-side extension points of this plugin and every other, with code: `pi:ui-extension-points`.

`pi:target-api` ("The chrome", "Plugins", "Plugin sources", "Modal routes", "16. Preferences"), `pi:apps` ("Switching
apps", "The chrome around an app"), `pi:page` ("Modal routes"); related plugins: `pi.control` (plugins, apply,
restart, and its agent tools), `pi.preferences`, `pi.home`, `pi.commands`, `pi.sign-in`.
