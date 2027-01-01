# headway

A progress bar for Claude Code sessions, above the prompt. Claude divides the work into steps and marks them as it goes, so you can see how far a session is without reading the conversation.

```text
2/5  ━━━━━━  ━━━━━━  ━━━━━━  ━━━━━━  ━━━━━━   Monthly expenses page   ⌃
```

Press the caret to open it. A gear beside the caret then opens the [settings](#settings).

```text
Steps                          Total 24 min   Activity of the step · Filters       Subagents
◐ Filters                             4 min   ◐ Adjusting how totals are computed  ◐ Check the old totals
○ Guide                                       ✓ Looking for where they are used      Comparing with last year
○ Release                                                                          ✓ Find similar pages
✓ Totals by month · tests pass       14 min
✓ Read the current page · 3 lists     6 min
```

- **Waiting:** a row under the bar, closed or open, says when the session waits, and for whom. See [below](#when-the-session-waits).
- **Steps:** each with the time it took, and a note on what came of it. Only work counts, not the time Claude waits for you. What is under way comes first, then what is next, then what is done, from the last.
- **Activity:** what is being done for each step under way, in a few words, written by a small model of your choice.
- **Subagents:** beside the activity, each with the step it works for.
- **In the background:** commands left to run by themselves, by their description, until they end.
- **Goal:** what you set with `/goal`, and whether it was reached.

You do nothing to fill it: Claude does, in any work of three or more steps. What you ask while it works goes on the bar too, as soon as Claude reads it.

## When the session waits

```text
2/5  ━━━━━━  ━━━━━━  ━━━━━━  ━━━━━━  ━━━━━━   Monthly expenses page   ⌃
⏸ Waits for you: which months to show
```

| The row says | When |
| --- | --- |
| Waits for you: an answer, or a permission | A question or a request for permission is open. |
| Waits for you: … | Claude needs something from you, and says what. |
| Goes on, and asks you: … | The same, while it works on the rest. |
| Waits for another session: … | Claude says so, until that session writes. |
| Waits for: … | Claude says what has to end or arrive. |
| Goes on by itself at 18:30 | It has booked a wake-up. |
| Your turn, or it waits for: … | It stopped with steps unfinished, and has left a command running or written to another session, but did not say whether it waits for it. |
| Your turn | It stopped with steps unfinished, and nothing else is going on. |

What is for you is in the colour of warnings. The first row and the booked wake-ups come from Claude Code itself; the rows with a "…" are Claude's own words, and it may forget them: then one of the last two stands in their place. Without steps there is no bar, and so no row.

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

Open the bar, which is there once Claude has set its steps, and press the gear. A choice is in force at once and is kept for every session on the machine; a session already open takes it the next time its bar is drawn.

| Setting | Default | What it does |
| --- | --- | --- |
| Long texts | Cut to one row | "In full" lets titles, notes and activities go on to more rows while the bar is open. |
| In new sessions | Closed | "Open" opens the bar in every new session, without pressing the caret. |
| Summaries of the activity | Yes | With "No" no model is asked for anything: the steps, their times, their notes, the subagents and what runs in the background stay, the activity goes, and every text stays in the language it was written in. The "?" beside it tells what the summaries are and what they cost. |
| Model for the summaries | Latest Haiku | The models of Claude Code's own menu. "Latest" moves on to a new version by itself; a single version stays that one. Haiku costs by far the least, and is what the summaries were tuned on. If a request goes to another model, or fails, the settings say so. |
| Subagents | Shown | Shows the subagents beside the steps. |
| Language of the labels | Automatic | Follows the conversation: Italian, or English for any other language. This is for the bar's own words; everything else is in the language you speak. |

**Coming from 1.1.0:** the settings were plugin options then, and are not carried over. If you had turned the summaries off, or chosen anything else, choose it again behind the gear.

## What the small model gets

The summaries are asked with your own Claude account, and count towards its usage. The model gets:

- the language you speak, the titles of the work and of its steps, their notes, what the session says it waits for, and the short description of each subagent's task;
- the names of the tools and files used, and the descriptions Claude writes of its commands;
- the goal, when it is longer than 60 characters, as you wrote it.

Of what Claude does, it never gets the commands, the search patterns, the web addresses, the contents of files or the prompts of the subagents. Titles, notes and descriptions are Claude's own words, though: whatever Claude writes there, the model reads. Claude is told to keep passwords and keys out of them.

**When it is asked.** While the bar is open: about every 15 seconds for the activity, if there is something new, and once for each new title, note, wait and command left in the background, to see whether it is in your language; one that is not is translated, with a request of its own. While it is closed: once for the title of the work and for each new wait, to shorten a long goal, and to pick the step of a subagent when more than one is under way. In a script that runs `claude -p`, where nobody sees the bar: never.

## What headway tells Claude

Claude always has the rule to fill the bar. While steps are unfinished, headway adds two reminders, for Claude alone: you do not see them in the conversation.

- **With each message of yours:** if it changes the work, put it on the bar before going on; if it does not, leave the bar as it is.
- **After the conversation is compacted:** the steps as they are, so that they keep their names, and with them their times and notes.

They are fixed texts of under 200 tokens, plus the names of the steps in the second, and make no request of their own.

## Good to know

- Seen at work in VS Code on Windows only. Mods are a young part of Claude Code: an update may break this one until it is adapted.
- The line "From the headway plugin" is Claude Code's own, and a plugin cannot remove it.
- The menu of the models comes from a file Claude Code keeps for its own (`cache/model-catalog` in its configuration folder). It is read while the settings are out, for the names of the models alone. Should it be missing, the menu has the latest Haiku, Sonnet, Opus and Fable.
- The goal is read in the conversation's own file, on your machine, because Claude Code offers a plugin no other way: what is added to it as a goal changes, and, when a session starts, back to the last goal. Nothing else is taken from it. A goal that Claude Code has paused looks like one under way.
- Only the main conversation fills the bar. Subagents appear in it, but cannot change it.
- A script that runs `claude -p` gets the bar's tool too, and may call it though nobody sees it.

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
