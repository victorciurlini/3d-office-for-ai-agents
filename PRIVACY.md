[English](PRIVACY.md) | [Português (Brasil)](PRIVACIDADE.md)

# Privacy

Office ("Escritório" is Portuguese for "office") runs on your machine. This document says what it writes to disk, what it keeps only in memory, and what leaves the computer. Everything was checked against the code of this version.

## What is written to disk

The folder is `~/.escritorio-agentes/` (or the one the `ESCRITORIO_DIR` variable points to). Nothing here expires on its own: **everything stays until you delete it**, with a single exception, the token usage history (`uso/`, below), which keeps 12 months. Outside Windows, the folder is created with `0700` and the token and the data files with `0600`.

| File | Contents |
|---|---|
| `token` | The access token for the local server (64 hexadecimal characters, generated on first run). Whoever has it controls your sessions, so don't share it. |
| `roles.json` | Which session is each project's Project Manager (project key and session id). |
| `pending-questions.json` | Questions and decisions still waiting for an answer (questions, decisions and "waiting for the user"), **with the question text, the options and the context**, so they come back if the server restarts. Without attached files. At most 100. Each entry leaves as soon as the question is answered or closed, its deadline passes or its session ends; a "waiting for the user" older than 24 hours does not come back. It stays only in this folder. |
| `decisoes.log` | A log of every decision request being published, closed, restored, failing or discarded: time, action, reason, ids, project key, kind, tool name and number of attempts. **Never** the question text, options, context, answer or token. Rotated by size (about 1 MB, plus one previous file, `decisoes.log.1`). |
| `session-queue.json` | Queued session requests (name, whole prompt, model, effort, folder, context and state). Up to 200, finished ones drop first. |
| `profile-roles.json` | The role you pinned for each agent profile. |
| `session-titles.json` | The name you gave each lead session (project key, session id and name), at most 500. |
| `agent-names.json` | The names you give to sub-agents: by project, by session and agent id (while the sub-agent runs) or by agent profile. |
| `appearance.json` | The looks you choose for the characters (colors, hair style and accessory from a fixed list): by session and agent id, by agent profile or by role. |
| `custom-roles.json` | The roles you create (identifier, names in both languages, abbreviation, color and desk zone), at most 12. |
| `session-roles.json` | The sessions marked as Product Owner: project key and session ids, up to 200. |
| `cwds.json` | Up to 5 working folders per project (the most recent), used to find the Kanban repository after the server restarts. |
| `projects.json` | The GitHub Project linked to each project (owner, type, number, repository) or the choice to use only the local board, and the preference to move cards automatically. |
| `uso/` | Only exists if you consent: the token usage history (section "Token usage", below). |
| `boards/<key>.json` | Each project's Kanban cache. It holds the link to the Project and the field ids; the columns and options; the cards (title, column, status, role, agent, lead, Dev, QA, assignees, type, number, address, repository, state, labels, and linked PRs); the local cards, with the description (up to 2000 characters); the link between session and card; the hidden cards; the PRs already seen as merged; the queue of pending writes (move, role, agent); and the offline state. |
| `backups/` | Only exists if you run `tools/sync-plugin.mjs` (a development sync): a copy of the plugin's previous folder, in `backups/plugin-<date>/`. Users of the installed plugin don't have this folder. |

The server does not write prompts, events, or instructions to disk. Of the questions, only the pending ones (`pending-questions.json`, above).

Outside that folder, the server writes only when you confirm **Create file** in the Cast's **New profile** dialog: the agent profile (`<name>.md`, with the text you typed) in `.claude/agents/` of the project folder or in `~/.claude/agents/`. An existing file is never overwritten.

## Token usage (only with consent)

The server can read the Claude Code transcripts to add up token usage. **It only does so after your consent**; before that, no transcript is opened or listed. Consenting and deleting only work from the browser, in the cost panel (**Costs** button, shortcut **U**): that is where you allow the read, see the numbers and delete the history. In Demo mode the panel uses made-up data and nothing is read. The cost is an estimate computed on this machine, with the price table shipped with the server (`server/precos.json`, which you can override with a `precos.json` in the data folder); no price is fetched from the internet.

**What is read:** the `projects/*/*.jsonl` files and the sub-agent ones (`subagents/agent-*.jsonl` and each one's `.meta.json`), for every project, in the Claude folder (`~/.claude` or `CLAUDE_CONFIG_DIR`). The file passes through memory, but only the fields below are extracted. Symbolic links and junctions inside `projects/` are not followed.

**What is stored:** only numbers and identifiers, aggregated by day, session, agent, project, branch, model and speed:

- day, first and last instant of each group;
- session and agent ids, whether it is a sub-agent, agent type and parent agent;
- name of the project folder (without the path; your home folder becomes `~`), an identifier for it and the branch;
- model, speed and the mark for requests with a prompt above 100 thousand tokens;
- number of responses and tokens (input, output, cache read and cache write);
- the card number and where it came from (branch name or sub-agent description);
- for incremental reading: salted hashes of responses and files, the instant and token numbers of each response, how far each file was read and the consent date. Role, card link and title are only combined at query time and are not written to `uso/`.

Conversation text, the sub-agent description (used only to find the card number and then discarded), commands, file paths and credentials are **never** stored.

**Where and for how long:** in `uso/`, in the data folder, on this machine only, for 12 months; anything older is deleted on the next read. The history stays even after Claude Code deletes old transcripts.

**Damaged history:** if the history becomes unreadable, the damaged file and its identifiers are kept in `uso/` (only the latest set, for 30 days, so its data may be up to 13 months old) before starting over; deleting removes it too.

**How to delete it:** with the **Delete history** button of the cost panel (which asks for confirmation) or, with the server stopped, by deleting the `uso/` folder. Deleting revokes the consent: nothing comes back on its own.

## What stays only in the server's memory

- The last 5 prompts of each session, cut at 8000 characters, and the subagents' prompts, cut at 16000.
- Recent events (tools, sessions, agents), at most 500 per project, and up to 60 agents per session.
- The agent's conversation (the narration between tools and the final answer of each turn), cut at 2000 characters, at most 150 messages per project, separate from the events. The plugin reads it from the session's local transcript, without calling the model, and the text only goes to the local server; it never goes to a log or to disk.
- Pending permissions and instructions, and questions already answered (the pending ones also go to `pending-questions.json`).
- The cast: name, description, model, and tools of the agent profiles (`.md`) from the project, your user, the office plugin, and enabled installed plugins. To find the latter, the plugin runs `claude plugin list --json` (read-only) when the session starts and reads only each one's `agents/` folder. The profiles' prompt body is not sent.
- The 5-hour and weekly quota of your account: only the percentage used, the renewal time and the time of the reading, only in the memory of the local server, gone when it stops. No plan, amount of money, email or account identifier.

All of this is lost when the server stops, including when it exits on its own for being idle (by default, after 60 minutes with no live sessions and no open browsers; the `ESCRITORIO_IDLE_EXIT_MIN` variable changes that period).

## Launcher files in the plugin

The `/escritorio` command writes an HTML shortcut to `offices/` inside the installed plugin's folder. The live shortcut (`live-<project>.html`) carries the token in the address, after the `#`. About 60 seconds after opening the browser, the plugin rewrites that same file without the token, and with every new session it cleans up the old shortcuts that are left. The Demo mode shortcut (`<project>.html`) never carries a token.

## In the browser

- The tab's `sessionStorage`: holds the token while the tab is open, under the key `esc-token`. Closing the tab erases it. The page also removes `#token=` from the address as soon as it reads it.
- `localStorage`: holds only screen preferences. It has no token and no session content.
  - `escritorio-agentes.layout.v1`: furniture layout (one key per project).
  - `escritorio-agentes.guia.v1`: records that you have seen the first-run guide.
  - `escritorio.idioma`: chosen language (PT or EN).
  - `escritorio.feedFiltro`: live activity filter (Conversation, Commands or All).
  - `escritorio.lancadorEscolha`: last model and effort picked in "New session".

## What leaves the machine

The server only accepts connections from `127.0.0.1`. It makes two outbound calls, both over HTTPS:

1. **`api.github.com` (GraphQL), for the Kanban board.** The server uses the `gh` credential (`gh auth token`) or the `ESCRITORIO_GH_TOKEN` variable, and sends it only in the `Authorization` header to GitHub. Periodic sync only runs while an office is open (every 30 seconds) or a session is live (every 2 minutes); with neither, it pauses. It needs a credential and a repository with `origin` on GitHub (or a Project you chose). Discovery reads the `origin` remote with `git` on your machine and asks GitHub which Projects the repository has. Once linked, the server reads the Project (fields, cards, comments, and issue descriptions) and writes to GitHub what you do on the board: move a card, change role and agent, create and edit issues, and reorder. The server sends GitHub: owner, repository, Project number, card and field ids, the title and description of issues you create or edit, and the value of the fields you change. Without a credential, or with `ESCRITORIO_GH_OFF=1`, none of this happens and the board stays local.
2. **`raw.githubusercontent.com`, for the version check.** The server downloads `plugin.json` from the distribution repository to compare versions. The live office triggers the check when the page opens, and again when you click to check. The result is cached for 1 hour. This reveals your IP address to GitHub. To turn it off, set `ESCRITORIO_FONTE_VERSAO=nenhuma`. When installed from a clone (the dev channel), the version comes from a local folder, with no network.

There is no CDN: Three.js is embedded in the page. There is no telemetry or analytics, and nothing is sent to any server run by this project. The prompts and the answers of the sessions only pass through the Claude Code you already use.

## How to delete everything

1. Stop the server (or wait for it to exit when idle).
2. Delete the `~/.escritorio-agentes/` folder. This removes the token, the roles, the remembered folders, the links, the cached boards, and the backups. A new token is generated on the next run.
3. If you want, delete the `offices/` shortcuts from the plugin's folder and the browser's `localStorage` (the preferences listed under "In the browser") for `127.0.0.1:37821`.
4. To uninstall the plugin: `claude plugin uninstall escritorio-agentes@escritorio-agentes`.
