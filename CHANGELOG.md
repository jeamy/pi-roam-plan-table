# Changelog

## [0.7.5]

- Screenshots preserve resolution: compact boards download as a PNG; long boards download as one ZIP of numbered, slightly overlapping PNGs.
- PDFs always include the full selected saved plan, even when the screen shows a diff or an unsaved draft.

## [0.7.4]

- The PDF starts with table status and the selected plan; agent cards, brief and turn history follow. It respects the print dialog’s paper size rather than forcing a named page, which could create an empty first sheet.

## [0.7.3]

- **Print / save PDF** lays out the table on pages with selectable text and its diagram, without the Pi sidebar or a raster screenshot.

## [0.7.2]

- **Save screenshot** downloads the scrollable board as a PNG, without the Pi sidebar or a server upload.

## [0.7.1]

- **Go on for** opens a field for optional instructions, whether the plan has been accepted or is still awaiting a decision. Confirm to start the next turns with those instructions already recorded.

## [0.7.0]

- A wired planning board with a brief, round budget and numbered agent cards. Move a model earlier or later in the turn order before starting the run.
- Pick Pi default, Neon or Flight Plan. The preference is personal and changes only Plan Table. Inspired by [Kurowire](https://github.com/pasevin/kurowire) by Aleksandr Pasevin.
- The version matrix marks the plan version currently shown, separately from acceptance.

## [0.6.0]

- Renamed the plugin to **Plan Table** in both languages; the plugin ID and existing plans stay the same.
- Set up a run on a card-based board: enter the brief, add or remove agents (two to six), choose each model and set the round limit.
- During a run, see the active agent, jump to its session or a plan version, and read the plan and activity side by side on wider screens.

## [0.5.0]

- **Save as…** writes a version of the plan into a Markdown file where the agents work. The version accepted later is
  saved there too.
- Say in the brief or to the table where the plan is to be saved ("save it in docs/xyz"), and it is once you accept it.
- A file that isn't the table's own is never replaced without asking.

## [0.4.1]

- The number of agents (2 to 6) is chosen beside the rounds (1 to 10); both start as you chose them last.

## [0.4.0]

- Start form: the line-ups used last with one click, and one model for all. A model that is gone is marked.
- Suggestions on a paragraph or the diagram; the agents say what they did about them.
- Edit the plan by hand, also from an older version. The agents see what changed.
- Cost per turn and for the table, by list prices.

## [0.3.0]

- A failed or paused turn can go on with another model.
- The table shows the provider's error in its own words (a used-up credit, for example), also after skipping.

## [0.2.0]

- The table as a picture with a field per turn, and the plan as a diagram the agents keep up to date.
- Live view of what the agent whose turn it is does.

## [0.1.0]

- The plan table: agents develop a plan in turns until a person accepts it or the rounds are used up.
