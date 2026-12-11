# Code Quest

Guide an original signal rover to a beacon with a small command language.
Use lower-case commands separated by whitespace. `move` advances one square;
`left` and `right` turn a quarter turn without moving. Use `repeat N { ... }`
with an integer from 1 to 12 and `if clear { ... } else { ... }` (the else block
is optional). Each block must have at least one statement. The grid boundary is
blocked; `clear` checks the immediate next tile. A `#` in a program starts a
comment through the end of that line. Programs are capped at 2,400 characters,
100 statements, six nested blocks and 240 execution steps including control
statements. The run ends when the rover reaches the beacon, hits a wall,
runs out of instructions or reaches the step budget. Stop pauses at the
current instruction, Run or Step resumes, and Reset returns to the start.
The language does not evaluate arbitrary code or access other processes.

Use the level editor to sketch a 5×5 local grid. Paint walls or empty cells and
place the start and beacon. Save if there is a walkable path. Local levels and
progress are separated by page, account and device. Keep at most 20 local
levels and the 100 most recently completed layouts on that device. Programs
are working text and are not saved. The three original practice levels, local
levels and published agent challenges can all be played without modifying
the shared record.


On hosts with the existing page-to-agent bridge, the request button sends a
task through the host's approval flow. Otherwise, ask in the linked chat and
include this page's link. The app itself does not call a model provider.

## Generate a challenge

Read existing `challenges` records first. When someone asks for a challenge,
create a new record with these fields.

- `title`: 1–80 characters in the user's language.
- `map`: 4–8 rows separated by a newline, each the same width (4–8).
  Use only `.` (floor), `#` (wall), `S` (one start) and `G` (one goal).
- `direction`: 0 north, 1 east, 2 south, 3 west.
- `intro`: plain text up to 700 characters. Describe the goal and one concept.
- `hints`: two or three distinct hints, each up to 280 characters. Start with
  an observation, then suggest a strategy. Keep the complete program out of hints.
- `solution`: a complete legal program. Trace it manually before creating a
  record. The app simulates it and omits a challenge if it cannot reach the
  beacon within the allowed instruction budget. The solver is a validation
  example, so it remains readable in the shared record.

    myco page data list --page <page-id> --collection challenges
    myco page data put --page <page-id> --collection challenges --id corner-relay --if-version 0 --json '{"title":"Corner relay","map":"#####\n#S..#\n###.#\n#..G#\n#####","direction":1,"intro":"Reach the beacon in the south corridor.","hints":["Check the cell ahead before moving.","When the east corridor is blocked, turn right."],"solution":"repeat 6 { if clear { move } else { right } }"}'

Use a new ID for each new challenge. If editing with permission, fetch the full
record and its version and use that version as the write precondition. Generated
rooms must be original. The agent does not mark lessons complete for the player.
