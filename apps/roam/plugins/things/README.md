# Workspaces

The pages people use to run their workspaces and things: each place's and thing's Settings, Share (who has which
role, invite links, Private), the add sheet ("+ New"), Move, the person and group pages, and the owners' overviews of
everyone in the Pi. The workspaces, things, roles and their rules are the base's things layer; this plugin draws them
and the forms people answer an agent's requests with.

## What it adds

- **Settings faces** (`Settings`): one screen per place or thing, every control applying at once. A place's: You (at
  Global: your Profile, Preferences, Pi on this device, Sign in another device and Sign-ins), its Things (here and inherited, grouped by kind), + New here, Inherit things,
  Disabled here, This Pi (at Global, for owners), Share, and Manage (Opens with, Move…, Archive, Delete… where the app
  offers them). A thing's: its name, its kind's own settings, Share and Manage.
- **Share** (`Share`, also in a sheet: `ManageDialog`): People with access, each with their role and where it is set,
  Add access, invite links, the open links, Private.
- **The invite sheet** (`Invite`): makes an invite link to a place or one thing there.
- **The add sheet** (`AddThing`, "+ New"): the kinds you may make here, Recommended here first, then More (places and
  things), with configuration kinds in a fold; a make form with its Private choice.
- **The move sheet** (`MoveDialog`): moves a workspace or a thing to another place.
- **The person page** (view `pi.things.person`) and **the group page** (view `pi.things.group`).
- **This Pi's overviews** (owners, on Global's Settings): All people, All groups, All invite links.
- **Commands on a shown target** (`TargetCommands`): Copy link, Share… and Copy invite link… (for who may share it).
- **Request forms** for Question, Give role and Make, and the shared cards and sheets for plugin requests.
  The transcript card shows the waiting label. A sheet opened from that card repeats the request icon and title
  and shows the outcome when it arrives. The Inbox shows the waiting label in the detail view.
  **RequestBrowser** (`/v1/web/things`) shows requests in a pane on desktop and shares the row
  menu's bottom drawer on phones. It can put navigation in the header and keeps each unfinished
  Question reply until the pane or drawer closes.
- **TitledPage** (`/v1/web/things`) gives pages such as Inbox the Settings column, icon, read-only title and subtitle.
- The page's shared parts other plugins draw with: rows, sheets, pickers, confirm popovers, "Not available", the
  title row, what an app shows for a place it can't show.

## For agents

This plugin gives agents no tools: what they do with workspaces goes through the `pi__things__workspace` tools, given
by the harness plugin's places and things tools (`pi.harness.places`, a switch per tool): listing things and
workspaces, open, rename, move and preview a move, remove, archive and restore, ask a person, ask for Admin
somewhere (`ask_elevation`, given back with `drop_elevation`), ask for a thing (`request`, `request_schema`), and list
or withdraw requests. The same roles decide for them as for people on these pages. A request an agent raises (`ask`,
`ask_elevation`, `request`) shows here as a Question, Give Admin or Make card a person answers.

## For people

- **Settings**: in the coding app the rail's gear (Global's Settings) or a row's ⋯ Settings, or the command menu's
  Open settings for what is shown. A section without the tick it needs is read only, never hidden. A thing's row
  opens its Settings; its ⋯ offers Open, Rename, Move… (for a thing from above Override here or Disable here), Share…
  for who may share it, Settings, what plugins add to things in the sidebar, and Delete… **Enable** in Disabled here
  brings it back. The link with a left chevron opens the named parent's Settings.
- **Share**: from Settings, a row's ⋯ Share…, or the command menu's Share…. Press a party to change their Role (the
  four rungs or Use inherited; a plugin's roles as checks under it), read why they have it (the row that decides it
  and who set it), or remove them (Remove from here; Not here for a role from above). An owner also gets Make owner
  and, on a person who is no owner, Remove from this Pi. Add access gives a person, a group or a session's agents a
  role (Participant to begin with); someone it doesn't find is invited by link, and a group it doesn't find is made
  there. Private stops roles from above at this place.
- **Share by link**: Create link (or Copy invite link… in the command menu, unlimited uses, valid a day) makes a link
  to the place (on a thing's Share, to the thing) with a name, a role (Participant to begin with) and, under Options,
  its uses (unlimited by default, one, or a number), how long it is valid (an hour to 90 days, a day by default), and
  a group it joins. Open links are listed under Share by link; a link's sheet shows the link again (Show link), and
  Revoke ends one, optionally removing the people who came through it.
- **+ New**: pick a kind, name it, choose Private if you want only you and the people you add to see it, Make.
- **Move…**: pick the destination level by level; for a workspace the sheet says what the move would take from it
  (things that stop coming there, people no longer there, group uses removed) before you Move.
- **People and groups**: a person's page shows them as the place sees them (owner, through which group, where their
  role comes from); they themself and owners also see their details and groups, and your own page leads to your
  settings and sign-ins. A group's page lists its members (Add member where you manage it), where it is used, and the
  invite links joining it. New group, under Add access's Groups, makes a group managed by this place, with a role
  here.
- **This Pi** (owners): All people (each person's roles by place, groups, sign-ins; Make owner or Remove as owner, End
  sign-ins, Remove from this Pi), All groups, All invite links.

## Rules

- Roles: a row at a place holds there and below; a row on a thing for that thing only. Your own row decides over group
  rows farther up; a nearer group row can raise you, never lower you.
- What a rung gives, in short: Viewer sees a place, its things and people, and reads things; Participant changes
  content and, for people, may request; Editor makes, moves, removes, renames and hides (for agents, hiding needs
  Admin); Admin shares (roles, Private, invites, groups).
- Private stops rows from above; an Admin row from above still passes. Private at a make is chosen then, in one
  commit.
- Global (the root) can't be moved, archived or renamed, and has no Private.
- Disable here (Hide) stops a thing from above applying here and below; Override here makes a nearer thing of the kind
  that takes effect here instead.
- A fixed thing is part of its workspace and can't be removed or moved. A thing kept from a config file shows where
  it is set and is changed by editing that file. A thing device policy holds back shows why to whoever manages it.
- An invite link is redeemed by its secret's hash; the secret is kept too, so Share holders can copy an open link
  again (one made before that can't be). A one-use link suggests its name to the newcomer. On a Pi with no address others reach, a
  link works only on this device; the sheet says so and shows the ways plugins add to reach the Pi (turning on
  Radius's remote access, adding a host name).
- The owners' overviews and a person's management are owners' only; the machine's owner always stays an owner.

## More
The page-side extension points of this plugin and every other, with code: `pi:ui-extension-points`.

`pi:things`, `pi:target-api` ("10. People: persons, groups, invites", "11. Roles: who may", "A place's Settings",
"13. Requests and the Inbox"), `pi:apps` ("Settings screens"), `pi:names` (the words); related plugins: `pi.harness`
(the agents' workspace tools), `pi.chrome` (your settings), `pi.coding`, `pi.sign-in`, `pi.radius` (a public address
and rosters).
