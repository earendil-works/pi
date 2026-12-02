# 17 · Appendix: p4 for systems people

## The use case

You know how an operating system guards its objects, and you want p4's model in those terms before you read the
details. Petr wrote this mapping of p3 onto Windows NT ([p3 as Windows NT: things, workspaces, sessions,
agents](https://radius.earendil.com/artifact/01m8fss6r1es7avg9ffnmx2997)); his version predates the target API. This
appendix keeps his mapping, updates it (session ticks now live on the agent thing, settings and Configure are gone,
Manage ticks, interfaces, presence lets in) and redraws his diagrams. All credit for the analogy is Petr's.

## What you'll learn

- **The one-line map:** the server is the kernel's Object Manager and Security Reference Monitor; workspaces are
  directory objects, things named objects of a type, ticks access rights, grants ACEs; sessions are processes, the
  agent a process's restricted token, held references handles, conversations threads, machines devices.
- **Where the analogy breaks,** which is where p4's rules differ from what an NT person would assume.

## The Who may table is the Security tab

*Groceries' Share modal, read as NT's Security tab: rows are SIDs, columns are access rights, ✕ is a deny ACE.*

```mock
<div class="win">
  <div class="sheet">
    <div class="h">Share · Groceries <span class="muted">≈ Properties › Security</span></div>
    <table class="ticks">
      <tr><th></th><th>Read</th><th>Write</th></tr>
      <tr><td>Everyone here <span class="muted">≈ Everyone</span></td><td><span class="c given"></span></td><td><span class="c given"></span></td></tr>
      <tr><td>Agents <span class="muted">≈ a group SID in every agent token</span></td><td><span class="c given"></span></td><td><span class="c given"></span></td></tr>
      <tr><td>Leo <span class="muted">≈ a user SID</span></td><td><span class="c inherited"></span></td><td><span class="c withheld"></span></td></tr>
    </table>
    <div class="note">Unlike NT, a ✕ on Everyone takes only that route away; a ✕ on Leo's own row, or on Agents, beats every route, like a deny ACE.</div>
  </div>
</div>
```

## The namespace

*The server holds every named object. Workspaces are directories (a session is a leaf directory with its own process
object, the agent thing), things are named objects linked into one or more directories; grants flow down like
inheritable ACEs.*

```mermaid
flowchart TB
  subgraph SERVER["Server"]
    PI["\Pi<br/><small>directory: things.pi</small>"]
    CODING["\Pi\Coding<br/><small>directory: coding.coding</small>"]
    FAM["\Pi\Family<br/><small>directory: things.plain</small>"]
    S1["\Pi\Coding\p3\Deploy fix<br/><small>leaf directory: a session</small>"]
    A1["agent thing<br/><small>the process object, fixed</small>"]
    TOOLS["coding tools<br/><small>object of type tools.coding</small>"]
    NOTES["Groceries<br/><small>object of type notes.notes</small>"]
  end
  PI --> CODING
  PI --> FAM
  CODING --> S1
  S1 -. "name" .-> A1
  CODING -. "name" .-> TOOLS
  FAM -. "name" .-> NOTES
  class A1 focus;
  class PI,CODING,FAM,S1 things;
  class TOOLS,NOTES plugin;
classDef focus fill:#fff4e5,stroke:#d9822b,stroke-width:2px,color:#1d2126;
classDef plugin fill:#ffffff,stroke:#5b6472,color:#1d2126;
classDef things fill:#e8f0fd,stroke:#2f6fdb,color:#1d2126;
classDef store fill:#f1f3f6,stroke:#9aa3ad,color:#1d2126;
classDef later fill:#ffffff,stroke:#9aa3ad,stroke-dasharray:4 3,color:#69707a;
```

(The project p3 between Coding and Deploy fix is left out of the drawing.)

## Who runs where

*The shell runs with a person's token; each session's process with its agent's restricted token. Both reach objects
only through calls into the kernel; real work runs on devices.*

```mermaid
flowchart TB
  subgraph PAGE["Page · Anna"]
    SHELL["the shell (Explorer)<br/><small>token: person Anna</small>"]
  end
  subgraph WORKER["Worker · Deploy fix"]
    PROC["a process, its threads<br/><small>token: agent of Deploy fix</small>"]
  end
  subgraph SERVER["Server"]
    KERNEL["kernel: Object Manager + SRM<br/><small>things layer, plugins as drivers</small>"]
  end
  DEV[("devices<br/><small>machines: this device, SSH</small>")]
  SHELL -- "open, call on handles" --> KERNEL
  PROC -- "open, call on handles" --> KERNEL
  PROC -- "I/O: bash, files (Work)" --> DEV
  class KERNEL focus;
  class SHELL,PROC plugin;
  class DEV store;
classDef focus fill:#fff4e5,stroke:#d9822b,stroke-width:2px,color:#1d2126;
classDef plugin fill:#ffffff,stroke:#5b6472,color:#1d2126;
classDef things fill:#e8f0fd,stroke:#2f6fdb,color:#1d2126;
classDef store fill:#f1f3f6,stroke:#9aa3ad,color:#1d2126;
classDef later fill:#ffffff,stroke:#9aa3ad,stroke-dasharray:4 3,color:#69707a;
```

## The mapping

| p4 (target API) | Windows NT | Note |
|---|---|---|
| server | kernel: Object Manager + Security Reference Monitor | owns every named object; the single hub |
| plugin | a kernel-mode driver (server facet) plus a user-mode DLL in every process (worker facet) | trusted, unconfined; loaded and unloaded at runtime |
| kind | object type (File, Event, Section) | with type procedures: `making`, `made`, `deleted`, `workspaceGone` |
| interface, implementing kind | one object type, several drivers behind it | a File object over NTFS or over the SMB redirector; a machine over this device or an SSH host |
| thing | named object of that type | lives in the kernel; outlives processes |
| workspace | directory object | `\Pi\Family` |
| link | a name of the object in a directory | the same object under several names |
| a kind's ticks (Read, Write, Vote, Bash) | type-specific access rights (the low bits of the mask) | like `FILE_READ_DATA`, `EVENT_MODIFY_STATE` |
| workspace ticks: Make, Link, Hide, Rename, Manage people, Manage ticks | directory rights: `DIRECTORY_CREATE_OBJECT` (Make), adding and removing names (Link), `WRITE_DAC` (Manage ticks) | Configure is gone; Rename also sets a thing's default view |
| grant | ACE in the object's DACL | party × thing × workspace |
| grants reaching below | inheritable ACEs | below a link, rows can only withhold |
| ✕ (withheld) | a deny ACE | on a person's own row or the Agents row, it beats every route |
| `stacking: "nearest"` | `Local\` shadowing `Global\` | the nearest name wins |
| party | SID | person: user SID; group: group SID; Everyone here: Everyone |
| the agents | a group SID every agent's token contains | a grant to it reaches every session's agent |
| one session's agent | the process's own SID | a grant to it reaches that session's agents only |
| agent-only and people-only ticks | (no clean NT equivalent) | Bash only to agents, Send and Stop only to people |
| admission | `SeAccessCheck` at handle open | the granted rights recorded with the reference |
| held reference | a handle | opened at `{ workspace, thing }` |
| session | a process, with its directory | one id: the directory, the process, the token's SID, the data folder |
| the agent thing (Read, Send, Stop, Configure, Archive subagents) | the process object and its rights (`PROCESS_QUERY_INFORMATION`, `PROCESS_TERMINATE`, ...) | was "session ticks" on the session itself; now a fixed thing in the session, served on the server |
| worker | the process's address space and runtime, DLLs mapped in | every plugin's worker facet in every worker, state private to each |
| harness, harness part | the user-mode runtime; a type's DLL | turns handles into tools |
| code mode | a script interpreter inside the process | its calls use the process's handles and token |
| conversation, subagent | threads | same token, shared memory |
| machine | a device object, remote ones through a redirector | the hands; Use for people, Work for agents |
| page | the shell under a user's token | people open objects directly; no process needed |
| Chord | system calls and ALPC | |

**What the target API changed in Petr's table:**
- **No `@open`, no Configure, no settings.** At least one tick lets a party in; Configure became Rename; a setting is a
  method behind a kind's own tick.
- **Presence lets in.** Everyone put into a directory may list it and open the directories below they are in, with
  zero workspace ticks. NT has no clean match; the nearest is that membership itself grants traverse and list.
- **Things you hold no tick on aren't listed,** like access-based enumeration on an SMB share, except for managers,
  who get bare rows: a holder of Manage ticks may edit a DACL without read access, as `WRITE_DAC` allows in NT.
- **The owner's Manage ticks can't be withheld,** as an NT object's owner always keeps `READ_CONTROL` and `WRITE_DAC`.
- **Management rights go to named SIDs only:** Manage people and Manage ticks never go to the Agents group, only to one
  session's agent.

## One tool call

*Weekly shop's agent writes to Groceries, which comes down from Family (its agents hold Write there): the handle
carries the token; the kernel checks the granted rights and tells every other holder.*

```mermaid
sequenceDiagram
  participant M as Model
  participant W as Worker (Weekly shop)
  participant S as Server: kernel (things layer)
  participant N as Server: Groceries object
  participant P as Anna's page
  M->>W: notes_write(Groceries, add "Milk")
  W->>W: the part's tool: withTicks(ref, "write")
  rect rgb(255,244,229)
  W->>S: add on the handle, token: agent of Weekly shop
  S->>S: granted rights on the handle include Write?
  end
  S->>N: add({ text: "Milk" })
  N-->>W: ok
  N-->>P: live update: every other holder sees it
```

## Where the analogy breaks

- **Rights depend on the name you open through.** In NT the DACL sits on the object; every name gives the same check.
  In p4 grants are per link: Groceries can be writable through Family and read-only through another workspace it is
  linked in.
- **Handles are rechecked live.** NT keeps a handle's granted access until it is closed. p4 re-admits on every change:
  a withheld tick removes the member at once, and a call under way is rejected (chapter 15).
- **A deny on a group isn't a deny for its members.** ✕ on Everyone or on a group takes away only that route; another
  route still gives the tick. Only ✕ on a person's own row or on the Agents row beats every route.
- **Threads' narrower rights aren't enforced.** A subagent's tool list is chosen by the agent and can be widened again:
  a convenience, not a boundary.
- **Processes can't create processes.** A session is a leaf: its agent makes things only in its own session, never a
  session. Coordinator agents that make sessions elsewhere come later.
- **A process can hold management rights, and anyone who may write to it can use them.** A setup agent with Manage
  ticks is a confused deputy by design; who may Send to its session decides who can ask it (chapter 13).
- **The kernel is hot-swappable.** Plugins (drivers) reload without a restart.
- **AI-less apps** are a person in the shell working with objects: no session process runs at all.

## Recap

| p4 | NT | Chapter |
|---|---|---|
| things layer | Object Manager + SRM | [15](15-under-the-hood.md) |
| ticks, grants, ✕ | access rights, ACEs, deny ACEs | [3](03-read-and-write.md), [7](07-who-may.md) |
| session, agent thing | process, process object | [11](11-sessions.md) |
| held reference | handle | [2](02-agents-use-it.md) |
| implementing kind | a driver behind one object type | [9](09-interfaces-machines.md) |
