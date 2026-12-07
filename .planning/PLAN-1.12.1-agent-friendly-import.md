# PLAN 1.12.1: tab sets an AI agent can write

Written 2026-12-07T17:23:18+00:00. The owner asked whether a command-line tool (CLI) for the
extension would help AI agents such as Claude or Codex. This file keeps that analysis and the
decision that followed it: Option B, recorded as ADR-050. Built 2026-12-07 on branch
`fix/1.12.1-active-tab-refresh` (steps 1 to 3; the optional link in step 4 is not built), and
live-tested in the 9226 browser with a set an assistant would write, wrapped in a code fence.

## The analysis

### What a CLI would need

Everything the extension knows lives inside Chrome: tabs, rules and preferences in
`chrome.storage.sync`, unread counts on the Gmail page. A separate program cannot read either.
The only bridge Chrome offers is native messaging: a small helper program the user installs on
their computer, which Chrome lets the extension talk to. An agent would then run commands such
as `glt tabs list`, `glt tabs add --search "from:boss is:unread" --title Boss`, `glt counts`,
`glt rules add --tab Newsletters --archive-after 14` or `glt export`, each passing through the
helper into the extension. It would work only while Chrome runs with Gmail open.

**Table A1: Use cases, and whether a CLI is the right tool**

| Use case | Example | Value | Better done another way? |
|---|---|---|---|
| Set up tabs from plain English | "Make me tabs for each client and colour the urgent ones" | Medium | Yes: the agent writes our import file |
| Teams and Workspace setups | One tab set for 50 staff | Medium to high for teams | Yes: a shared file or a link that adds a tab set |
| "What's waiting for me?" | The agent reads unread counts per tab | Low | Yes: agents with Gmail access can search mail directly |
| Cleanup rules | "Archive newsletters after 14 days" | Medium | Partly: the rule ends as Apps Script in the user's own account |
| Diagnostics and support | The agent reads integration health | Low to medium | Yes: Copy diagnostics exists |
| Our own testing | Drive the extension in tests and the drift canary | Medium for us | We already drive it through the browser (CDP) |

**Table A2: What a real CLI costs**

| Cost | Why it matters |
|---|---|
| A helper installed outside the Chrome Web Store | Most users will not; installers for Mac, Windows and Linux |
| The `nativeMessaging` permission | Another permission for store review, and a less simple privacy story |
| Security | Any local program could change Gmail settings through the helper, so it needs access control |
| Upkeep | A CLI and a helper to ship and support, for a small audience |

**Table A3: Options**

| Option | What | Effort | Benefit |
|---|---|---|---|
| A. Nothing now | Wait for demand | None | Nothing lost |
| **B. Agent-friendly import (chosen)** | Publish the tab-set format; let Settings add a pasted tab set; optionally a link that opens the extension with the tabs filled in | Small | Any agent can set up tabs today; nothing to install; no new permission; helps the website be cited by AI tools |
| C. CLI over native messaging | As above | Large | Power users and admins only, at the costs in A2 |
| D. An MCP server instead | The same bridge, exposed as MCP | Large | Same costs as C; worth it only if agents come to work inside Gmail more broadly |

Revisit C or D only when teams or several users ask for automation.

## What Option B is

1. **A tab-set format, published.** A small JSON shape an agent can write without our code:
   `{ "gmailTabsSet": 1, "tabs": [{ "title": "Boss", "search": "from:boss is:unread", "color": "red" },
   { "title": "Clients", "label": "Clients" }, { "title": "Starred", "view": "starred" }] }`.
   No account address, no ids, no rules (rules stay a separate, deliberate step). Documented on
   the website (a "For AI assistants" section on the guide page) and in its llms.txt, which
   the website repository's prerender script writes.
2. **Add, not replace.** Today's import replaces every tab and asks for the right account. A tab
   set instead adds its tabs, skips any already on the bar, and keeps everything else: the
   starter tabs path (`addTabs` op) already does exactly this.
3. **Paste it in.** Settings, Your tabs, gains "Add a tab set": paste the text, see the tabs it
   will add (the same preview as starter tabs), press Add. The in-Gmail Configure tabs import
   accepts the same text. Validated like an import: size cap, known fields only, text never
   markup, colours only from the palette, searches as Gmail searches.
4. **Optional link.** `https://palworks.github.io/Gmail-Labels-As-Tabs/add/#<encoded set>`: the
   website page shows the tabs and a button that hands them to the extension. Only if it can be
   done without a new permission or host; the fragment never reaches a server.

## Tests and checks

Unit tests for the parser (every field, hostile input, size, duplicates), the add-only merge,
and the paste flow on both surfaces; the layout audit gains the paste dialog; a live run in the
9226 browser with a set written by an agent. No new permission, no new host.
