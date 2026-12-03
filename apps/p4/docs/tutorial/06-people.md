# 6 · People: guests, groups, and who is here

## The use case

Anna wants Kim, the babysitter, in Weekly shop: Kim should read the family's lists there and follow what the agent does,
change nothing, and meet nobody else of the family. Leo is in Family through the group Kids, which Family manages, and
in his own place, Kids' corner, by name. Gran is in Family by name. For Leo's birthday, Anna plans the presents in
Birthday, so Leo must not be there, although he comes down from Family like everyone else. Who is here shows each of
these and is where Anna changes them.

## What you'll learn

- **Persons and invites:** one kind of person; an invite link (`Workspace.invite`) brings someone in as a member or a
  guest; what a guest gets comes from the workspace's Guests group and each kind's `guests` ticks, which notebooks now
  declare.
- **Groups and who manages them:** `Workspace.makeGroup`, `useGroup` with `addMember` and `removeMember`; a group a
  workspace manages stays inside that workspace's subtree.
- **Presence and hiding:** the `Party` type; `putIn`, `takeOut`, `hideParty` and `setShowsPeople` on `Workspace`, all
  under the workspace tick Manage people.
- **Who is here:** the built-in `<WhoIsHere workspace />` and `<Invite workspace onClose />`, and what people see of
  each other.
- **The person and group pages:** `things.person` and `things.group`, `usePerson` and `<PersonDetails person />`, a
  person's own rename.

## What Anna sees

*Birthday's Who is here, as Anna: Kids and Gran come down from Family; Leo is switched off here, so he isn't present
in Birthday.*

```mock
<div class="win">
  <div class="bar"><span class="crumbs">Pi › Family › <b>Birthday</b></span><span class="who">Anna</span></div>
  <div class="body">
    <div class="h">Who is here <span class="btn">Invite</span></div>
    <div class="row"><span class="badge k-person">A</span> Anna <span class="muted">· put in here (made Birthday)</span></div>
    <div class="row"><span class="switch on"></span> <span class="badge k-group">K</span> Kids <span class="muted">· from Family · managed by Family</span></div>
    <div class="row"><span class="switch"></span> <span class="badge k-person">L</span> Leo <span class="muted">· through Kids · hidden here</span></div>
    <div class="row"><span class="switch on"></span> <span class="badge k-person">G</span> Gran <span class="muted">· from Family</span></div>
    <div class="row"><span class="switch on"></span> Show people from above <span class="muted">(the default for new ones)</span></div>
    <div class="note">Switches need Manage people here. Leo's switch takes only him out; Kids stays.</div>
  </div>
</div>
```

*The invite dialog on Weekly shop: Anna picks guest, so Kim gets only what the session gives its guests.*

```mock
<div class="win">
  <div class="sheet">
    <div class="h">Invite to Weekly shop</div>
    <div class="row">Name <span class="input">Kim</span></div>
    <div class="row">As <span class="chip">Member</span> <span class="chip">● Guest</span></div>
    <div class="row">Valid <span class="input">7 days ▾</span> Uses <span class="input">One ▾</span></div>
    <div class="row">Also join <span class="input">no group ▾</span></div>
    <div class="row"><span class="btn primary">Make link</span></div>
    <div class="note">A guest never counts as "Everyone here" and sees no other members.</div>
  </div>
</div>
```

## Persons and invites

**Problem.** Kim has no account. Anna must bring her in without a shared password, and decide at that moment how much
Kim gets: as much as anyone in the session, or only what the session gives visitors.

**Example.** On Weekly shop, Anna makes an invite link for "Kim" as a **guest** and sends it. Kim opens it; p4 makes
her a person, signs her in, and puts her into Weekly shop's **Guests group**. She counts as that group only. The
Guests group gets, on every thing available in the session, each kind's `guests` ticks. So Kim
reads Picnic, Hardware store and Groceries (from above too), because notebooks now declare `guests: ["read"]`, and the
session's transcript (chapter 11). She can't add a note: Write isn't a guest tick. Had Anna picked **member**, Kim
would be put into the session by name and count as Everyone here, with Read and Write on Groceries from above.

**Rule.**
- **There is one kind of person:** a name and, for the machine's owner, the owner flag. What a person reaches is data
  (where they are present, their ticks), never their kind of sign-in.
- **`Workspace.invite({ name, role, uses?, expires?, group? })`** answers `{ url }`. `role` is `"member"` (put in by
  name) or `"guest"` (in the workspace's Guests group). `uses` is `"one"` (the default) or `"several"`, `expires` how
  long the link is valid in ms (7 days when left out), `group` a group the person joins too. It needs Manage people in
  the workspace. `name` only labels the link until the person signs in.
- **A guest gets the Guests group's grant,** never written per thing: the Guests group is an outside group the
  workspace manages, made and put in at its first guest. On every thing available in the workspace and below, things
  from above and things linked later included, it has each kind's `guests` ticks, capped per tick: a tick only if
  Everyone here has it. It has no rows of its own to edit.
- **Shares come later:** a share (decisions 98, 100, 103) would bring its own guest group with a level and its own
  link; `Workspace.invite` takes no level. This chapter's guests are Weekly shop's.
- **A guest never counts as Everyone here** and sees no other members of the workspace. To keep one thing from Kim,
  Anna hides it in Weekly shop, for everyone there; the Guests group's grant is not a cell to edit per thing. A row
  naming Kim herself works like anyone's.
- **Redeeming checks again:** the inviter must still hold Manage people there when the link is used, and pass the
  group's manager check; a refused link brings no one in. What the link puts in is Anna's act by hand: removing Anna
  later leaves Kim where she is.
- **Signing in:** the owner link signs in the owner; an invite link makes a person, or adds a signed-in one, and signs
  them in. A person sees and ends their own sign-ins on `/me`.

*Kim's invite: Anna's page asks for a link; when Kim opens it the things layer makes her a person and puts her into
Weekly shop's Guests group, in one commit; then the sign-in plugin signs her in and spends the link.*

```mermaid
sequenceDiagram
  participant A as Anna's page
  participant S as Server: things store
  participant K as Kim's page
  A->>S: invite({ name: "Kim", role: "guest" }) on Weekly shop
  S-->>A: { url }
  Note over A,K: Anna sends the link
  K->>S: opens the link
  rect rgb(255,244,229)
  Note over S: one commit: Kim a person, in Weekly shop's Guests group
  end
  S-->>K: signed in, Weekly shop opens
```

## Groups, and who manages them

**Problem.** Leo should be in Family and in every workspace Family's people get, and so should a second child later,
without Anna adding each child everywhere. But whoever may change a group's members decides who gets in wherever the
group is put in, so that power must stay where it belongs.

**Example.** Anna makes the group Kids on Family's `Workspace` (`makeGroup({ name: "Kids" })`): Kids is **managed by
Family**, so whoever holds Manage people in Family changes its members. She puts Kids into Family and adds Leo. Leo is
now present in Family through Kids, and in everything below where Kids isn't hidden. Could Anna also put Kids into
Coding, her work app beside Family? No: then whoever manages Family's people would decide who gets into Coding.

**Rule.**
- **Each group has one manager,** and one check decides every change of its members, direct or through an invite:

| Managed by | Who changes its members | Example |
|---|---|---|
| a workspace | holders of Manage people in that workspace | Kids, managed by Family; Weekly shop's Guests group |
| people | the owners (named managers come later) | a group Anna keeps herself |
| a share | the share (its guest group) | a share's guests (later) |
| a sign-in provider | only the provider | a company's groups from SAML or Radius |

- **A workspace-managed group stays in its subtree:** it may be put in and given ticks only at or below its managing
  workspace. The things store refuses it elsewhere, not only the picker.
- **Workspace managers change members only,** not the group's name, managers or existence. There is no group removal;
  a workspace-managed group goes with its workspace.
- **A person counts as every group they are in.** Leo in Family counts as Kids and, because Kids isn't an outside group
  like a Guests group, as Everyone here. Chapter 7 adds up the ticks of these routes.

## Presence: putting in, taking out, hiding

**Problem.** Keeping Leo out of Birthday must hold whichever way he would come in. He isn't put into Birthday by
anyone: he comes down from Family, through Kids. Taking Kids out of Family would take him out of everything; removing
him from Kids would do the same.

**Example.** In Birthday's Who is here, Anna switches Leo off. Leo still counts as Kids in Family, still sees Groceries
and Kids' corner, but in Birthday he is not present: Birthday isn't in his lists, and links to it show him nothing.
Kids stays on in Birthday, so a second child added to Kids later would be present there; Anna would switch that child
off too, or switch Kids off.

**Rule.** Presence is decided per workspace from three sources: who is put in here, who is present above and shown
here, and the members of the groups among them. Manage people here gives the switches:
- **`putIn({ party })`** puts a person or group in here; **`takeOut({ party })`** takes out one put in here.
- **`hideParty({ party, shown })`** switches a person or group from above (or a person through a group) off here, or
  on again.
- **`setShowsPeople({ shown })`** sets the default for people from above. A workspace kind declares where it
  starts (`showsPeople`); a private session starts with it off (chapter 11).
- **Presence comes down like things:** hidden in Birthday means hidden in everything below Birthday too.

The parties are one type, shared with the ticks of chapter 7:

```ts
// excerpt: @earendil-works/p4/v1
type Party =
  | { kind: "everyone" }                    // everyone here (people only)
  | { kind: "agents" }                      // the agents of every session here and below
  | { kind: "person"; person: string }
  | { kind: "group"; group: string }
  | { kind: "agent"; session: string };     // one session's agents
```

*Who is present in Birthday: parties come down from Family unless switched off; a switch on Leo beats his group.*

```mermaid
flowchart TB
  F["Family<br/><small>put in: Anna, Kids, Gran</small>"]:::things
  K["Kids<br/><small>group, managed by Family: Leo</small>"]:::things
  B["Birthday<br/><small>present: Anna, Kids, Gran</small>"]:::things
  L["Leo in Birthday<br/><small>not present</small>"]:::focus
  KC["Kids' corner<br/><small>put in: Leo; from above: all</small>"]:::things
  F -- "people come down" --> B
  F -- "people come down" --> KC
  K -- "members count as Kids" --> F
  B == "hideParty({ party: Leo, shown: false })" ==> L
classDef focus fill:#fff4e5,stroke:#d9822b,stroke-width:2px,color:#1d2126;
classDef plugin fill:#ffffff,stroke:#5b6472,color:#1d2126;
classDef things fill:#e8f0fd,stroke:#2f6fdb,color:#1d2126;
classDef store fill:#f1f3f6,stroke:#9aa3ad,color:#1d2126;
classDef later fill:#ffffff,stroke:#9aa3ad,stroke-dasharray:4 3,color:#69707a;
```

### What people see of people

Names leak too, so the server filters every people list (the picker, Who is here, a group's members, chapter 7's
Who may) before it searches, sorts or sends anything:
- **The picker** offers only parties present where the caller is present as more than a guest (the owner: anyone),
  and for a put-in into a workspace the groups that workspace manages, also when they are put in nowhere.
- **Guests** see no other members of a workspace and no group's members: Kim's Who is here in Weekly shop lists no
  one but her.
- **A group's members** show to its managers and to members present where it is put in.
- **Agents manage no people** unless someone gives a named session's agent Manage people (chapter 13).

## The code

Who is here and the invite dialog are built in: `<WhoIsHere workspace />` lists people here and from above with their
switches and an Invite button, `<Invite workspace onClose />` is the dialog. Use them wherever they fit. Below: the
notes kind's one-line grant for guests, then two places in p4 that need narrower forms, with the same calls.

### `contract.ts`: a grant for guests

Until now notebooks gave guests nothing. One line in the notes kind changes that:

```ts
// excerpt: notes/contract.ts
// NotesKind as in chapter 4, with `guests` added to its default ticks
  defaultTicks: { everyone: ["read", "write"], agents: ["read", "write"], guests: ["read"] },
```

- **`guests`** names the ticks a workspace's Guests group gets on things of this kind: people ticks only, and
  ticks that change nothing (the author's promise; Settings labels them read-only).
- **It applies at once, to every notebook.** Unlike `everyone` and `agents`, which are written as rows when a thing is
  linked, `guests` is read live for the Guests group. Groceries and Picnic, linked long before, are readable
  for Kim the moment this version is installed.
- **Capped by Everyone here:** had Anna withheld Read and Write from Everyone here on a notebook (Write gives Read, so
  withholding Read alone leaves it in effect), the guests' Read would not count on it either.

### `invite-guest.tsx`: "Invite to watch" on a session

A session's header offers one button instead of the full dialog: a guest link, nothing to choose. The file belongs to
the plugin that draws the header it sits in (shown here as the things plugin's, beside its Who is here). A plugin
imports only p4's entry points, never another plugin's files, so an app drawing its own header (the coding app, chapter
11) keeps its own copy of the button, or reaches this one through a registry the owning plugin declares
(`defineRegistry`).

```tsx
// things/invite-guest.tsx
import { useState } from "react";
import { withTicks } from "@earendil-works/p4/v1";
import { useAction, useMessages, useWorkspace } from "@earendil-works/p4/v1/web";
import { messages } from "./messages.ts";

/** Invites someone to follow a session as a guest: Read on what the session gives its guests, nothing else. */
export function InviteGuest({ session }: { session: string }) {
  const held = useWorkspace(session);               // loading | denied | ready { ref }
  const ws = held.kind === "ready" ? held.ref : undefined;
  const manage = ws && withTicks(ws, "managePeople");            // absent without Manage people here
  const [name, setName] = useState("");
  const [url, setUrl] = useState<string | undefined>(undefined);
  const action = useAction();
  const { t } = useMessages(messages);
  if (manage === undefined) return null;
  return (
    <form onSubmit={(e) => { e.preventDefault(); action.run(async (ctx) => setUrl((await manage.invite({ name, role: "guest" }, ctx)).url)); }}>
      <input value={name} onChange={(e) => setName(e.target.value)} placeholder={t("guestName")} required />
      <button type="submit">{t("inviteGuest")}</button>
      {url && <p>{t("sendLink")} <code>{url}</code></p>}
      {action.error && <p role="alert">{action.error}</p>}
    </form>
  );
}
```

The texts it adds to the plugin's `messages.ts`:

```ts
// excerpt: things/messages.ts
    guestName: "Their name",
    inviteGuest: "Invite to watch",
    sendLink: "Send them this link:",
    members: "Members",
    remove: "Remove",
```

- **`withTicks(ws, "managePeople")`** is the Manage people check on the page: without it there is no button. The server
  checks again when the link is made and when it is used.
- **The link is shown once.** p4 keeps only a hash of its secret; Anna sends it herself.

### `group-members.tsx`: a group's members

A group's view lists the members and lets the group's manager change them. The things plugin's own group page
(`things.group`, below) does this; a plugin's own view of groups (`groupView`) is written the same way:

```tsx
// things/group-members.tsx
import { sourceKey, withTicks } from "@earendil-works/p4/v1";
import { useAction, useGroup, useMessages, useWatch } from "@earendil-works/p4/v1/web";
import { messages } from "./messages.ts";

/** A group's members, for whoever may see them; Remove for whoever passes the group's manager check. */
export function GroupMembers({ group }: { group: string }) {
  const ref = useGroup(group, { follow: ["members"] });         // Reference<Group> | undefined, its members with it
  const info = useWatch(ref?.info);                               // { group, name, managedBy }
  const members = useWatch(ref?.members);                         // { rows: { id, name, source }[] }, whole
  const change = ref && withTicks(ref, "change");
  const action = useAction();
  const { t } = useMessages(messages);
  if (info === undefined) return null;
  return (
    <section>
      <h2>{info.name}</h2>
      <h3>{t("members")}</h3>
      <ul>
        {members?.rows.map((row) => (
          <li key={`${row.id} ${sourceKey(row.source)}`}>
            {row.name}
            {change && (
              <button onClick={() => action.run((ctx) => change.removeMember({ person: row.id }, ctx))}>
                {t("remove")}
              </button>
            )}
          </li>
        ))}
      </ul>
      {action.error && <p role="alert">{action.error}</p>}
    </section>
  );
}
```

- **A member put in by two sources is two rows** (`source`: who put them in, `manual` for a person's or an agent's
  act by hand, else the share, provider or plugin that did); `removeMember` takes every row of theirs but a provider's
  and a share's (theirs to rewrite), so one put in by Radius too stays in.
- **The members come whole,** each row in the one row shape (`id` the person's): a group is at most an
  organization's size.
- **Those who may not see the members hold no `Group`** (a guest, someone present nowhere the group is put in): the
  hold is denied, so `ref` stays `undefined` and nothing is listed.
- **`addMember` and `removeMember` come together** with the manager check: for Kids, Manage people in Family. Adding
  takes `{ person }`, a person the picker offers the caller.

### The person and group pages

The things plugin registers the pages of persons and groups (`things.person`, `things.group`), so Leo's name in Who is
here opens his page, and Kids' opens Kids'. Kids' page is the code above, one row per person, with Add member (the
picker's persons, one pick at a time) for its manager. Leo's page shows his row as Who is here does, where he comes
from and the group he is here through; Leo and the owners also see his details:

```tsx
// excerpt: page code
const leoHeld = usePerson(leo);                       // themself and the owners only: info { id, name, owner }, groups
const rename = leoHeld && withTicks(leoHeld, "rename");
action.run((ctx) => rename.renamePerson({ name: "Leonardo" }, ctx));   // only Leo's own reference has it
```

- **A person renames only themself,** on their page or on `/me`, both through `<PersonDetails person />` (their name
  with Rename, the Owner chip, their groups). Every list showing Leo follows the rename by key: a name decides nobody's
  access.
- **A member here only through a group opens too:** in Family, Leo has no row of his own, only Kids does; Kids' page
  opens his page because `Locate` finds him through Kids (`through`, `from` where Kids was put in) for whoever may see
  Kids' members, by the same rule `Group` uses. Leo leaving Kids turns that page Not available.

### What Who is here calls

The built-in Who is here does the rest with `Workspace` methods, all under Manage people. The calls of this chapter's
use case:

```tsx
// excerpt: page code
// on Family: make Kids, put it in (Kids is managed by Family from now on)
const kids = await manage.makeGroup({ name: "Kids" }, ctx);
await manage.putIn({ party: { kind: "group", group: kids } }, ctx);

// on Kids' corner: Leo's invite as a member, joining Kids at the same time
const { url } = await kidsCorner.invite({ name: "Leo", role: "member", group: kids }, ctx);

// on Birthday: Leo comes down through Kids; switch him off here
await birthday.hideParty({ party: { kind: "person", person: leo }, shown: false }, ctx);

// on Coding, Anna's work app beside Family: Leo by name (Kids can't go there), so he may follow her coding sessions
await coding.putIn({ party: { kind: "person", person: leo } }, ctx);
```

- **Leo's invite** puts him into Kids' corner by name and into Kids. Kids' corner is in Family's subtree, so a link
  naming Kids may be made there; a link into Coding naming Kids is refused.
- **Leo in Coding** is put in by name, because Kids stays in Family's subtree. From chapter 9 on he is present in
  Coding and in its project p3 below it.
- **`takeOut`** would not work for Leo in Birthday: he isn't put in there. A person put in here is taken out; one who
  comes from above or through a group is hidden.

## What happens when ...

**Kim opens her link.** The things layer checks that Anna still holds Manage people in Weekly shop, makes Kim a
person and adds her to Weekly shop's Guests group, in one commit; then she is signed in and the link is spent. Her
page opens Weekly shop. Her What is here lists Picnic, Hardware store and Groceries (notebooks' `guests` tick), each
without an
add box; her Who is here lists only herself; her crumbs stop at the session, and Groceries' row says "from above",
never "from Family" (chapter 5).

**Anna switches Leo off in Birthday.** `hideParty` commits. Leo is no longer present in Birthday: it drops out of his
lists, and a Birthday page he had open shows denied. He is still present in Family and Kids' corner, and his notes in
Wish list still show in Birthday for the others (the notebook is linked there; chapter 5).

**Had Anna taken Kids out of Family** (she doesn't; later chapters rely on Leo being there through Kids), Leo would no
longer count as Kids or as Everyone here in Family. Family, Weekly shop and Groceries would disappear for him; running
calls on them would be refused as revoked. Kids' corner would stay: he is put in there by name, and Wish list is linked
there.

*Taking a group out: every member loses what the group alone gave them, at once; what they hold by another route
stays.*

```mermaid
sequenceDiagram
  participant A as Anna's page
  participant S as Server: things store
  participant L as Leo's page
  A->>S: takeOut({ party: Kids }) on Family
  rect rgb(255,244,229)
  Note over S: one commit, then the index: in Family's subtree only Kids' corner remains
  end
  S-->>L: Groceries view (Family): denied, not present
  S-->>L: Wish list view (Kids' corner): unchanged, put in by name
```

## Recap

| API | What it does |
|---|---|
| `Workspace.invite({ name, role, uses?, expires?, group? })` → `{ url }` | a link that brings a person in as a member or a guest (Manage people; [reference](16-reference.md)) |
| `defaultTicks.guests` | the ticks a workspace's Guests group gets on things of the kind, live, capped by Everyone here; guests are never Everyone here |
| `Workspace.makeGroup({ name })` | a group managed by this workspace, usable only in its subtree |
| `useGroup(group, { follow? })`: `info`, `members`, `addMember`, `removeMember` | a group's members (whole), changed by whoever passes its manager check |
| `usePerson(person, { follow? })`: `info`, `groups`, `renamePerson` | a person as themself and the owners see them; their own rename |
| `things.person`, `things.group`, `<PersonDetails person />` | the person and group pages and a person's details (also on `/me`) |
| `Party` | everyone, agents, a person, a group, one session's agents |
| `Workspace.putIn`, `takeOut({ party })` | put a person or group in here, or take out one put in here |
| `Workspace.hideParty({ party, shown })`, `setShowsPeople({ shown })` | switch people from above off here, one or by default |
| `<WhoIsHere workspace />`, `<Invite workspace onClose />` | the built-in people list with switches, and the invite dialog |

Next: [7 · Who may](07-who-may.md), where Anna changes who may do what, cell by cell.
