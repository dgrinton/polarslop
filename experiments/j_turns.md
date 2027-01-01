# Can cars do a J-turn?

In a J-turn, a car going backwards swings its nose round, and drives on the same
way, forwards, without losing most of its speed. The question was whether a bot
can do one here, on each kind of road, and whether a person could.

**Not a real one, as the game is now.** A bot can turn round, but it all but
stops first. A person could do that reliably only on concrete. With full
steering lock in reverse, a bot can do real ones on concrete, asphalt and snow,
and a person on concrete.

## How it was tried

`deno run experiments/j_turn.ts [material] [perfect|human]` drives cars on an
endless flat plane of each material, backwards at 10 to 50 m/s (top speed is
about 55). It tries 63 ways of doing it: which pedal to begin with, when to
drive forwards, when to catch the slide, and how long to lift off for. There are
two drivers:

- **Perfect** sees everything at once, and steers by any amount.
- **Human** sees things about 0.2 s late, gets its timing a bit wrong, and has
  keys that are on or off. It's a rough guess at a person, not measured from
  one. With practice they may do better. The numbers are for the best way found.

It works if the car faces forwards, and has settled, within 3.5 s.

## As the game is now

How often it works for a person, and how long it takes a bot:

| Backwards at | 10 m/s        | 20 m/s       | 30 m/s       | 40 m/s      | 50 m/s      |
| ------------ | ------------- | ------------ | ------------ | ----------- | ----------- |
| Concrete     | 100% / 2.1 s  | 100% / 2.3 s | 100% / 2.6 s | 59% / 3.1 s | 31% / 3.3 s |
| Asphalt      | never / 2.2 s | 16% / 2.5 s  | 26% / 3.1 s  | 18% / 3.4 s | 15% / never |
| Snow         | 9% / 2.3 s    | 21% / 2.5 s  | 27% / 3.2 s  | 50% / 3.3 s | 44% / never |
| Grass        | 25% / 2.9 s   | 73% / 3.1 s  | never        | never       | never       |
| Ice          | 7% / 2.6 s    | 31% / 3.1 s  | never        | never       | never       |

Even when it works, the car comes to a stop on the way, or rolls back a little.
From 30 m/s on asphalt and snow, a person also slides 18 to 49 m sideways, which
no road has room for. So does a bot from 40 m/s: over 30 m.

(The person sometimes manages 50 m/s where the bot never does. That's only
because luck varies what they do, while the bot does the same each time.)

## Why

`lockAt` in `shared/sim.ts` turns the front wheels less at speed: to about 10
degrees, where the tyres grip best. That's a help when driving forwards. In
reverse, the nose starts to come round, and then the front tyres slide along at
that angle themselves, with nothing left to push with. The turn stalls after 30
to 90 degrees.

What's left to swing the car is the grip of the rear tyres, which go first. So
it works best on concrete, where `rearGrip` is highest (1.3), and worst on ice,
where it's lowest (0.95).

## With full lock in reverse

The commit after this note lets the front wheels turn all the way when going
backwards at more than 3 m/s. Then:

| Backwards at | 10 m/s       | 20 m/s       | 30 m/s       | 40 m/s       | 50 m/s       |
| ------------ | ------------ | ------------ | ------------ | ------------ | ------------ |
| Concrete     | 100% / 1.9 s | 100% / 2.0 s | 100% / 1.6 s | 100% / 1.3 s | 100% / 1.3 s |
| Asphalt      | 16% / 2.2 s  | 27% / 2.4 s  | 34% / 2.2 s  | 33% / 2.1 s  | 19% / 1.9 s  |
| Snow         | 51% / 2.3 s  | 79% / 2.3 s  | 18% / 2.0 s  | 39% / 1.9 s  | 19% / 1.7 s  |
| Grass        | 25% / 2.9 s  | 56% / 3.1 s  | 3% / never   | 2% / 3.4 s   | never        |
| Ice          | 6% / 2.6 s   | 29% / 3.1 s  | 1% / never   | 1% / never   | never        |

On concrete, asphalt and snow, from 30 m/s up, a bot now stays within about 4 m
of its line. From 50 m/s, it never drops below 10 to 23 m/s: that's a J-turn.
The faster it goes, the better it works. For a person it's still hit and miss on
asphalt and snow: they get round, but don't catch it in time.

It isn't ready to merge:

- Bots that were spun round drive backwards worse, as they were tuned for the
  old steering. In a trial with one bot at a time, 53% stayed in range for 6 s,
  instead of 66%.
- The test "a bot that's spun round at speed goes on backwards" fails.
- Reversing at speed is probably twitchier for people too. Nobody has tried it
  by hand yet.

## Should bots do it?

Not as the game is now. Five seconds after starting to turn, they have covered
60 to 90 m. A bot that stays in reverse at 40 m/s would do about 200. With full
lock, a turn from 50 m/s gets them 140 to 200 m, which is closer, but still no
better than not turning. It might pay off on a long straight, as cars brake and
steer better forwards.

## What to try next

- Drive it by hand, with full lock, and see whether it's fun.
- Help people catch it, such as with more `YAW_DAMPING` while the car swings
  from backwards to forwards.
- Tune `BACKWARDS_PULL` and `BACKWARDS_DAMP` in `server/bot.ts` again for it.
