# Plan-Tisch

A plan table: several AI agents develop one plan together, taking turns at a table, until a person accepts it. A plugin for Pi Roam,
in English and German. [Deutsche Fassung](README.de.md)

## Install

In Pi Roam on the Plugins page › **Add plugin**, or in a terminal:

```sh
pi-roam plugin install git:github.com/jeamy/pi-roam-plan-table
```

Add `@v0.5.0` to stay on that version. A plugin's server part runs with access to all data of your Pi: only install what
you trust.

## How it works

1. Agent 1 proposes version 1.
2. Agent 2 takes it over, checks it and works its corrections in itself.
3. Agent 3 checks the result, also whether the round's corrections fit together, and corrects it too.
4. Then it is agent 1's turn again.

The table ends when a person accepts a version, which is possible at any time. It waits for you when the rounds are used
up (3 by default; a round is one turn of every agent), and can then go on for more. Two to six agents, each on a model of
its own.

- **The table as a picture:** whose turn it is, where the plan goes next, and a field per turn that opens its version.
- **The plan as a diagram:** the agents keep a Mermaid diagram of phases, steps and dependencies under the title. It is
  part of the plan's text.
- **Live:** what the agent whose turn it is does right now.
- **Tell the table:** holds for every agent from the next turn on and outranks the agents.
- **Suggest:** on every paragraph and on the diagram. The agents get the passage as a quote and are told to say under
  "Findings" what they did about it.
- **Edit:** you write the next version yourself, while no agent works. Editing an older version brings it back. At its
  next turn every agent sees what you changed.
- **Save as…:** writes the version shown into a Markdown file on the agents' machine, from their folder (`docs/plan.md`),
  from `~/` or by a full path; a folder gets a file named after the plan. You need the right to use that machine.
- **"Save it in docs/xyz":** say so in the brief or to the table, and the plan is saved there once you accept it. The page
  shows the path before, and you can take it back. A file that isn't the table's own is never replaced without asking.
- **Show changes:** the difference between a version and the one before.
- **Pause, go on, try again, skip, another model:** for a turn that hangs or failed.
- **Cost:** per turn and for the table, by the providers' list prices. With a subscription you pay differently.

The agents are told to only read and plan. That is an instruction, not a lock: their sessions have the same tools as any
other.

## Make one

In a project or a session: **+ New** › Plan table. An agent makes one with
`w1__plan_table__table__make({ name, brief, models, rounds? })` and reads it with `w1__plan_table__table__read`. Only a
person can accept a plan; the agent that made the table then gets a message.

> **Tip: ask your agent.** There is no settings file: brief, models, agents and rounds are chosen when a table starts. An
> agent can do that for you, for example: *"Make a plan table for moving our shop to a new server, with three different
> models and two rounds. Show me the brief first."* It can also explain the options.

## Good to know

- Every agent has a session of its own. A table's sessions are together in a place "Plan-Tisch: …" beside the table's
  session, or in its project. They stay when the table is deleted; archive the place by hand.
- A table in a session lets its agents work in that session's folder. Elsewhere the project's defaults apply.
- After a restart Pi goes on with the turn under way.

## Develop

`rules.ts` decides everything without I/O, `drive.ts` gives the turns, `store.ts` keeps the state and the versions.

```sh
npm install --ignore-scripts
npm run check
npm test
npm run test:page   # needs Chrome or Chromium
```

Run them with Node 26.15 or newer: an older one can't start the tests' sessions.

## License

[MIT](LICENSE)
