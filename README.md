# headway

A progress bar for Claude Code sessions, above the prompt. Claude divides the work into steps and marks them as it goes, so you can see how far a session is without reading the conversation.

```text
2/5  ━━━━━━  ━━━━━━  ━━━━━━  ━━━━━━  ━━━━━━   Monthly expenses page   ⌃
```

Press the caret to open it:

```text
Steps                          Total 24 min   Activity of the step                 Subagents
✓ Read the current page · 3 lists     6 min   ◐ Adjusting how totals are computed  ◐ Check the old totals
✓ Totals by month · tests pass       14 min   ✓ Looking for where they are used      Comparing with last year
◐ Filters                             4 min                                        ✓ Find similar pages
○ Guide
○ Release
```

- **Steps:** each with the time it took, and a note on what came of it. Only work counts, not the time Claude waits for you.
- **Activity:** what is being done for each step under way, in a few words, written by a small model.
- **Subagents:** beside the step they work for.
- **Goal:** what you set with `/goal`, and whether it was reached.

You do nothing to fill it: Claude does, in any work of three or more steps.

## Install

You need [Git](https://git-scm.com) and an up-to-date Claude Code: its VS Code extension draws bars like this one since 2.1.299, and headway is tested on 2.1.358.

**In VS Code**, open this address, for example from the address bar of a browser, and choose who to install it for:

```text
vscode://anthropic.claude-code/install-plugin?plugin=headway&marketplace=smigol124/headway
```

Or type `/plugins` in the Claude panel, add `smigol124/headway` under **Marketplaces**, then install **headway** under **Plugins**.

**In a terminal session**, type:

```text
/plugin install headway --marketplace smigol124/headway
```

Sessions already open need `/reload-plugins`, or to be opened again.

**To update:** in `/plugins`, refresh the marketplace, then **Update** on headway. In a terminal, `claude plugin update headway@headway`.

## Settings

In VS Code: `/plugins`, then **Configure options** on headway. In a terminal: `/config`. A change applies from the next time the session is opened or its plugins reloaded.

| Setting | Default | What it does |
| --- | --- | --- |
| Summaries of the activity | on | Off, no model is asked for anything: the steps, their times and the subagents stay, the activity goes. A subagent keeps the title it was given, whatever its language. |
| Model for the summaries | `haiku` | `haiku`, `sonnet` or `opus`. Haiku costs by far the least, and is what the summaries were tuned on. |
| Subagents | on | Shows the subagents beside the steps. |
| Open from the start | off | Opens the bar in every new session, without pressing the caret. |
| Language of the labels | `auto` | `auto` follows the conversation: Italian, or English for any other language. This is for the bar's own words. Everything else is in the language you speak: the title of a subagent, which Claude at times writes in English, is translated when it is not. |

## What the small model gets

The summaries are asked with your own Claude account, and count towards its usage. The model gets:

- the language you speak, the titles of the work and of its steps, and the short description of each subagent's task;
- the names of the tools and files used, and the descriptions Claude writes of its commands;
- the goal, when it is longer than 60 characters.

Of what Claude does, it never gets the commands, the search patterns, the web addresses, the contents of files or the prompts of the subagents. The goal it gets as you wrote it. The activity is asked for only while the bar is open. With the bar closed, the model only shortens a long goal, checks the language of the title of each subagent, and picks its step when more than one is under way.

## Good to know

- Seen at work in VS Code on Windows only. Mods are a young part of Claude Code: an update may break this one until it is adapted.
- The line "From the headway plugin" is Claude Code's own, and a plugin cannot remove it.
- Only the main conversation fills the bar. Subagents appear in it, but cannot change it.
- A script that runs `claude -p` gets the bar's tool too, and may use it though nobody sees it.

## Develop

The code is in `hooks/register.tsx`. Claude Code writes the types it needs in `.claude-plugin/types/` when it loads the plugin from a folder.

```text
claude --plugin-dir .       try it in one session
claude plugin test .        run the tests
claude plugin validate .    check the manifest and the module
```

Raise `version` in `.claude-plugin/plugin.json` at each release.

## License

[MIT](LICENSE)
