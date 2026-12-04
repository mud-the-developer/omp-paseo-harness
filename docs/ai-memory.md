# ai-memory next to this setup

[ai-memory](https://github.com/akitaonrails/ai-memory) gives agent sessions a shared memory. A local server keeps a Markdown wiki and a SQLite index, and each agent CLI records its sessions into it. This repository does not install ai-memory and ships none of its files. The installer does one thing about it: it switches off the MCP server entry that ai-memory's own setup creates, because the skills from the same setup reach the server through the CLI.

This page is how ai-memory was added on the workstation this setup comes from, with ai-memory 3.6.7, OMP 19.2.1 and Paseo 0.18.2. Everything here was run there unless it is marked *from source* or listed under "Not checked".

## Install it through its own installer

Use ai-memory's installer and its `setup` command. The files `setup` generates hold absolute paths, so generate them on each machine and do not copy them from another one. Read the install script before you pipe it into a shell.

```sh
curl -fsSL https://github.com/akitaonrails/ai-memory/releases/latest/download/install.sh | sh
ai-memory setup --yes --agent omp
ai-memory install-hooks --agent omp --apply --project-strategy repo-root
```

- `setup` prepares the data folder, registers a user service for the server and connects OMP. For OMP it wrote an `ai-memory` entry in `~/.omp/agent/mcp.json`, the extension `~/.omp/agent/extensions/ai-memory-omp.ts`, six `ai-memory-*` skills in `~/.agents/skills/` and the service unit.
- The extension is what records sessions. It sends OMP's session events to the server over HTTP and does not need the MCP entry.
- `--project-strategy repo-root` files a subfolder or a Git worktree under the project of its main checkout. Paseo creates worktree workspaces, and with this strategy an agent in the main checkout and one in a Paseo worktree were recorded under the same project.
- In a throwaway home directory, `ai-memory uninstall --apply` removed the extension, the MCP entry and the six skills, and kept the data folder.
- The first line installs whatever release is the latest; that was 3.6.7 here. *From the install script, not run in this form:* to get a fixed release, download the script of that release and name the version, `curl -fsSL https://github.com/akitaonrails/ai-memory/releases/download/v3.6.7/install.sh | AI_MEMORY_VERSION=3.6.7 sh`.
- The installer links the `ai-memory` command into `~/.local/bin`. Agents call that command, so the directory has to be on the `PATH` of whatever starts them, including a Paseo daemon that runs as a service ([Running the daemon as a service](paseo.md#running-the-daemon-as-a-service)).

## Settings changed after setup

Three values were changed in ai-memory's `config.toml`, which is in its data folder (`~/.local/share/ai-memory/` on Linux):

```toml
[handoff]
claim_on_session_start = false
create_on_session_end = false

[profile]
enabled = false
```

Restart the server after you edit the file, with `systemctl --user restart ai-memory.service` on Linux. *From source:* the server reads these values once, when it starts. On the workstation the service was started after the last edit.

- **Handoffs are left only on request.** Paseo keeps several long-lived agents in one project. With the defaults, the next agent to start claims a handoff that was meant for another agent, and a handoff is created every time Paseo closes an agent's process. With both values off, an agent leaves a handoff when you ask it to: one agent left one with `memory_handoff_begin`, and the next agent got it as a notice at its start and accepted it with `memory_handoff_accept`.
- **The project profile is off.** OMP records each native subagent as a session of its own, with the brief the lead wrote as that session's user prompt. All four preferences the profile picked were sentences from such briefs. ai-memory's documentation offers `harvest_prompts = "interactive"` for this, together with `AI_MEMORY_SESSION_ORIGIN=automation` on automated sessions, but that variable cannot be given to OMP's subagents or to Paseo-created agents alone.

## Then run this repository's installer

Run ai-memory's `setup` first and this repository's installer after it. The installer finds the `ai-memory` entry in `~/.omp/agent/mcp.json` and sets its `enabled` to `false`. It creates neither the file nor the entry, so on a machine without ai-memory it does nothing. The [README](../README.md#what-the-installer-changes) has the exact rule and the guards.

With the entry off, the MCP tool list (7,223 characters) and the server's instructions (4,028 characters) are no longer part of every request. Agents call the memory tools from the shell, as the ai-memory skills describe:

```sh
ai-memory call memory_query '{"query": "what did we decide about retries"}'
```

Four things were checked before the entry was switched off:

- From a shell, `memory_query`, `memory_recent` and `memory_handoff_list` answered through `ai-memory call`.
- A session started with the entry off was still recorded by the extension.
- A Haiku session in OMP's `full` mode looked memory up through `ai-memory call` without being told to.
- In Paseo's `ask` mode, an MCP `memory_query` call stopped at an approval request while the entry was still on, so a shell command that waits for approval is no worse.

Running `ai-memory setup` again can switch the entry back on; run this installer again after it. To keep the MCP server, set `enabled` to `true` in [`omp/mcp.json`](../omp/mcp.json) before you install.

## Things to know

- A session that is already running loads the extension only after it restarts. OMP's subagents were the exception: four subagents started by a session without the extension were recorded.
- A new session receives a summary of the unfinished recent sessions of the same project. It was about 3 KB in one test.
- Paseo checks each provider every 30 minutes by starting `omp` for a moment, and each check is recorded as a session with a start and an end and nothing else. `[ingest] drop_events` does not accept session start and end events, so these sessions cannot be filtered out by configuration.
- Antigravity's CLI was left unconnected. Its hooks go into a file that every `agy` process reads. With them installed against a test server, both a Paseo Antigravity agent and the `agy` process that OMP starts as a model backend were recorded, so an OMP session on a Gemini model would be recorded twice. The OMP extension already records those sessions.
- Sharing one server between machines needs the address that clients use to reach the server in the server's `bind` and `allowed_hosts`; a request for a host name that is not in `allowed_hosts` gets 403 even with the right token. On a client, set `AI_MEMORY_SERVER_URL` and `AI_MEMORY_AUTH_TOKEN` and run `install-mcp` and `install-hooks`; that writes the token into `mcp.json` in plain text, and the connection is plain HTTP. This was tried only between two addresses of the same machine.

## Not checked

- Another machine, Windows and macOS, and ai-memory versions other than 3.6.7.
- Whether this repository's installer should refuse to switch the entry off when the ai-memory skills or the CLI are missing. It looks only at the entry.
