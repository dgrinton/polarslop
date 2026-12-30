# Notes for Claude

- This uses Deno, not Node. Before committing, run
  `deno fmt client server shared`, `deno lint`, `deno task check` and
  `deno task test`.
- `shared/` is the simulation. It runs on the server and in every client, which
  predicts ahead and replays its inputs over each snapshot. So it must be
  deterministic: no `Math.random`, clocks or DOM, and all its state goes in
  `World`, which must survive JSON. Otherwise cars jitter.
- `server/` is the authority. It alone runs pickups, bots, rounds, and anything
  random. `client/` draws, plays sounds and reads controls. The one exception is
  the demo (`client/demo.ts`), which runs `Game` in the browser: so keep
  `server/game.ts` and what it imports free of Deno's own APIs.
- Don't trust messages from clients: check them in `shared/protocol.ts`.
- Tuning values are constants at the top of each file, and get changed often.
  Tests shouldn't depend on their exact values: import or derive them.
- y is up. Heading 0 faces +z, and increases to the left. The simulation runs at
  60 ticks per second, and durations are in ticks.
- Add `?lag=100&jitter=30` to the address to try a bad connection.
