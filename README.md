# Context Manager

A Claude Code mod by Miguel Lins. It opens a pane where you turn plugins, skills, MCP servers and mods on or off, for any scope, with one click.

## Why context matters

Claude reads everything in its context window before it answers: your prompt, the chat history, the memory files, and the description of every plugin, skill, agent and MCP tool that is loaded. This space is limited, and every token in it has a cost.

A full window causes three problems:

- **Quality drops.** Claude must find the useful facts in a large amount of text. Unrelated tools and instructions compete with your task, and the answers get less accurate.
- **Cost and latency rise.** Claude sends the same loaded items with every request. A large MCP server can add thousands of tokens to each turn.
- **Space runs out sooner.** The chat reaches the limit earlier, and it must compact or restart.

Context engineering is the practice of choosing what goes into the window. The goal is to give Claude the smallest set of information that is enough for the task. It means loading only the plugins, skills and servers that the current work needs. A repository for a web app does not need the tools of a trading plugin. A documentation repository does not need a database server.

The difficult part is to do this for many repositories. Each repository needs a different set, and Claude Code stores each choice in a different file.

## What the mod does

The `/cm` command opens the Context Manager pane. The pane has two tabs:

- **Global** changes every folder.
- **Folder** changes only the repository of the current chat.

Each tab lists these sections. Each item has an On/Off switch.

| Section | Global switch writes | Folder switch writes |
|---|---|---|
| Claude Mods | `~/.claude/mods/switches.json` | `enabledPlugins` in `.claude/settings.local.json` |
| Plugins | `enabledPlugins` in `~/.claude/settings.json` | `enabledPlugins` in `.claude/settings.local.json` |
| MCP Servers | not available | `mcpOff` in `~/.claude/mods/repo-switches.json` |
| Skills | `skillOverrides` in `~/.claude/settings.json` | `skillOverrides` in `.claude/settings.local.json` |

The pane also shows:

- **Token cost.** Each row shows how many tokens the item uses. `-1.2k` is the saving when you turn an on item off. `+1.2k` is the cost when you turn an off item on. Each section has a subtotal, and each tab has a total.
- **Memory and Agents.** Read-only sections that show the token cost of each memory file and each agent.
- **Notes.** One line for what each item does and one line for when to use it. Haiku writes the notes once and the mod stores them. You can override a note in `~/.claude/mods/notes.json`.
- **Filter.** All, On or Off, so that you can see quickly what is loaded.
- **Reload and restart hints.** After you change a plugin or a skill, a Reload button runs `/reload-plugins`. After you change an MCP server, the row shows a restart hint.

### The pane

The Global and Folder tabs show the total token cost, and the filter sits below them. The first section is Claude Mods. A mod can have Open, Hide or Show buttons next to its switch.

![The Context Manager pane: the Global and folder tabs, the All, On and Off filter, and the Claude Mods section](assets/pane-mods.png)

Plugins list the skills that each plugin brings. A plugin that is off shows a white name and an off switch.

![The Plugins section with the token cost of each plugin and two plugins turned off](assets/pane-plugins.png)

MCP Servers are the largest cost in this example: one server adds 7.3k tokens to every request.

![The MCP Servers section with Claude Artifacts, Context7, Asana, Atlassian, Datadog, GitHub, Gmail and other servers](assets/pane-mcp-servers.png)

Skills that only run by a slash command, such as `/be-ambitious`, show a cost of 0 because they are not in the context.

![The Skills section with the token cost of each skill](assets/pane-skills.png)

The mod never changes a file that it does not own without your click. If a settings file does not parse as JSON, the mod writes nothing and shows a toast.

## Without the mod

You must change each setting by hand, in each repository. For a user with 10 repositories, 12 plugins, 20 skills and 6 MCP servers, this is the work for one change in one repository.

**1. Find out what is loaded.** Run `/context` in a chat. It shows the token use by category. It does not tell you which settings file controls an item.

**2. Turn off a plugin for this repository.**

```bash
cd ~/code/my-repo
claude plugin disable some-plugin@some-marketplace --scope local
```

Do this once for each plugin and each repository. Use `claude plugin list` to see the exact keys.

**3. Turn off a skill for this repository.** Open `.claude/settings.local.json` and add the skill to `skillOverrides`. If you set the skill to off in `~/.claude/settings.json`, you must write `"on"` here to turn it back on.

```json
{
  "skillOverrides": {
    "some-skill": "off",
    "another-skill": "off"
  }
}
```

**4. Turn off an MCP server for this repository.** The method depends on where the server comes from.

- A server from the repository's `.mcp.json`: add its name to `disabledMcpjsonServers` in `.claude/settings.local.json`.

  ```json
  {
    "disabledMcpjsonServers": ["some-server"]
  }
  ```

- A server from a plugin, or a claude.ai connector: open `/mcp` in a chat in that repository and turn the server off. Claude Code records the choice for this project in `~/.claude.json`. You cannot write this list by hand as a documented setting.

**5. Check the result.** Start a new chat, run `/context`, and compare the numbers. If a number did not change, you wrote the wrong file, and you start again.

**6. Repeat for the next repository.** Each repository needs steps 2 to 5 again. When you change your mind, you edit the same files again.

This process is slow and error-prone. You must remember the file, the key and the scope of each item. A typing error in a JSON file stops the settings from loading.

## With the mod

1. Open the chat in the repository.
2. Type `/cm`.
3. Click the switches.

The pane picks the correct file for the tab, keeps the other keys of the file, and removes an entry when it equals the inherited state, so that the settings file stays small. You see the token saving at once, before you change anything.

| Task | Without the mod | With the mod |
|---|---|---|
| Turn off a plugin in one repository | `claude plugin disable ... --scope local` | One click on the Folder tab |
| Turn off a skill in one repository | Edit `skillOverrides` by hand | One click on the Folder tab |
| Turn off an MCP server in one repository | Edit `disabledMcpjsonServers`, or use `/mcp` | One click on the Folder tab |
| Turn off a plugin everywhere | Edit `~/.claude/settings.json` | One click on the Global tab |
| See what each item costs | Run `/context` and match names | The cost is in each row |
| Do it for 10 repositories | 10 times the steps above | Open `/cm` in each chat and click |

## Install

1. Add the marketplace.

   ```bash
   claude plugin marketplace add miguellins/context-manager
   ```

2. Install the mod.

   ```bash
   claude plugin install context-manager@context-manager
   ```

3. In a chat, run `/reload-plugins`, then `/cm`.

## Notes

- The pane works on the terminal and on Claude Desktop.
- A change to a plugin or skill applies after `/reload-plugins`. A change to an MCP server applies after the chat restarts.
- When a server is off for a repository, the mod refuses its connection (`mcp.connect`) in that repository and keeps the other repositories unchanged.
- A mod that does not read `switches.json` shows "Not switchable yet" on the Global tab.
