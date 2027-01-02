# Polarslop

An online game for up to 8 players in a room, in the browser. Drive round a
small icy track, pick up weapons and shoot each other. The last car standing
wins.

## Play

You need [Deno](https://deno.com) 2 (made with 2.9). There's nothing else to
install.

```
deno task dev --bots=3
```

Then open <http://localhost:8000>, enter a name and press Join. Add or remove
bots in the lobby, then start the game. A round needs at least two cars, so
without bots or friends you'll just be practising.

Several people can share one computer and screen. Press "Add a human" in the lobby
or the menu for each of the others, up to 4. They each get a controller, and you
play with whatever is left: the keyboard, or the first controller if there are
enough. To change that, press the button beside someone's name. If it swaps with
somebody, they get the old one in return. Browsers only notice a controller once
you press a button on it, and most see no more than 4.

The host can also split the room into teams, and everyone picks theirs in the
lobby. The last team with a car left wins, but you can still hurt your own. So
your team mates have a coloured pad on the road under them, that only your team
sees.

The host can also change how much damage weapons do, and how hard they throw cars
about, from 0 to 300% of the usual, and how big the cars are, from 50 to 200%.

The host can choose which weapons are in the boxes, too. Without any, there are no
boxes.

The walls at the ends of the track change every round. With "Always wall in the
ends", which is also up to the host, those round the far side are always there,
and only those that join the straights still change.

The speedway has an "Icy" option: the road freezes over, and stands in
the open sea, without the fence or the stands.

The Tokyo freeway is still being built. Where there's no parapet, you can drive
right off it, and in two places there's no road at all: keep your foot down, and
jump. The roads that join it are closed, and the barriers there are solid. The
cones, signs and striped boards can be knocked about, but they won't stop you.
They're put back for the next round.

Out of town, it gets narrower, and winds up through rice fields and a village to
a shrine in the mountains, and back down. Cars can ride up on the banks, but a
few of the bends have no rail, and a long drop instead.

Mirror mode, also for the host to choose in the lobby, swaps left and right on
the track for everyone in the room.

Night mode, chosen in the same place, is the same track in the dark, lit by lamps
and headlights, for as long as yours still work. In Tokyo it's always night.

Your browser remembers these choices, and how many bots you had, for the next
room you open.

To win a round, you have to last a second longer than the others. If the last
cars go out more or less together, or all end up stuck on their roofs, nobody
wins, and the points stay as they are.

Each round gives 2 points to the winner and 1 for second place, but takes 1 from
the second last and 2 from the last. Teams add up their players' points. To win
the game, win a round and have 10 points after it, or however many the host
chose. Nobody goes further below 0 than that.

After 20 rounds it's sudden death: nobody loses points any more, so the game
can't go on for ever. The host can change when that starts.

To see how it's done, press "Watch the bots" in the lobby. They play by
themselves in your browser, on the track and by the rules chosen there, until you
go back or the host starts the game. As many play as there are bots in the lobby,
or 8 if there are none. You can fire missiles at them, like those who are out,
but without waiting 5 seconds between them. With just one bot, it laps the track
alone, without weapons or rounds.

Practising alone, without bots, your laps are timed from the start line, and the
best ones for each track are kept. A lap doesn't count if you fall off, cut
across the grass of the speedway, go back over the line or use a weapon. After
any of those, the next one starts at the line. Having a weapon is fine, except
for a quadcopter, which works by itself. Laps in mirror mode count like any other,
and the icy speedway has a list of its own. Only cars of the usual size get on the
lists. The three best are in the lobby, below the tracks.

|           | Keyboard          | Controller         | Phone          |
| --------- | ----------------- | ------------------ | -------------- |
| Drive     | WASD or arrows    | Stick and triggers | ◀, ▶ and Brake |
| Handbrake | Space or Shift    | A or LB            |                |
| Fire      | F, Enter or click | X or RB            | Fire           |

Controllers work in the menus too: move with the stick or the D-pad, press A to
choose and B to go back. Left and right change numbers. Start opens the menu.
You still need a keyboard to type a name, and a click or a key press for sound.

On a phone, the car accelerates by itself. For a boost, hold Brake, and let go
as the countdown reaches GO.

Music has its own volume and mute button, at the bottom right. "Volume" is for
everything together. The music follows the round: the fewer cars are left, the
more there's going on, and it's muffled while a missile is after you.

Press P to show the frame rate, what's being drawn, and how the connection is.
The version is at the bottom left: the number of commits, and the last one.

- It's icy: brake early for the turns, steer in, then use the gas to swing the
  back round. The handbrake is for tight spins.
- Drive through a purple box to get a random weapon.
- Hold fire for 2 seconds to charge the laser cannon. It then goes off by itself,
  through every car in front of you, and throws aside those it only just misses.
  Let go, and it has to start again.
- A quadcopter on your roof works by itself: it turns you the right way up, points
  you down the track if you're facing the wrong way, and pulls you back when
  you're about to go over the edge, for as long as the battery lasts. That's 20 seconds at most, even if you never need it. Fire to
  jump two cars high, which uses up all that's left, but it still lands you on
  your wheels.
- Fave, the giant stick man, comes in a box like any other weapon. It sits on
  your roof until you fire. Then it roars, crouches, and jumps at the leader,
  or at the car behind you if that's you, and comes down on them. It only hurts
  whoever is right under it, and stops following them for the last moment, so
  swerve when you hear it. It stands where it landed for a minute, and
  cars bounce off its legs. Any weapon that hits it takes it down.
- Blink teleports you a short way forwards, through whatever is in between, but
  not into a wall. Land right on top of a car to blow it up into the air. Cars
  that you only just touch are pushed aside. Nothing shows you where you'll end
  up, so learn to judge the distance.
- The giant snake shoots off your roof and down the track, after whoever is next.
  It hurts the cars it runs into, shoves them aside and slithers on past. It keeps
  lapping until the round is over, so it comes for you too in the end. One hit
  from any weapon kills it. If you're a bomb, it steals that when it touches you,
  and blows up instead of you.
- One box is a trap: it turns you into a bomb, all black with a burning fuse.
  After 10 seconds you blow up, along with anyone close by. Touch another car
  before then, and it's their problem instead, with whatever is left of the fuse.
- The iron ball drops out behind you, and rolls on as fast as you were going. It
  does no damage, but it weighs as much as four cars, so it blocks the road and
  knocks cars aside until it goes over the edge. Mind it when you brake.
- The side lanes have more boxes, but end in a jump. Take it at 90 km/h or more,
  or you won't reach the other side.
- Accelerate just as the countdown reaches GO for a boost, but not too early.
- Damage never knocks you out, but it makes your car wobbly and hard to steer.
- Cars can end up on their roof, where you can't drive. If you're lucky, a hit
  from a weapon flips you back over, and so may firing a mortar into the ground.
  If not, you still win if everyone else goes out first, but off the screen,
  you're out.
- Don't fall into the sea, or get too far from the leader, or you're out. You can turn
  back, as long as you keep level with them on the other straight.
- Once you're out, hold your reticle over a car to lock on, then fire a missile.
  It comes from the camera, as if that were a helicopter. The host can turn
  these death missiles off, under "Advanced options" in the lobby.

## Play with friends

```
deno task build
deno run --allow-net --allow-read=client,data --allow-write=data server/main.ts --host=0.0.0.0 --laps=data/laps.json
```

The best laps are saved in the file after `--laps`, and Deno has to be allowed to
read and write its folder. Without either, it says so when it starts, and forgets
them when it stops. If you replace the whole folder of the game for a new version, keep that
file somewhere else. To start the lists again, stop the server and delete it.

To play together, enter the same room name, or share the address once you're in:
it has the room in it, like `/?room=frosty-seal`. A room closes when the last
person leaves. Its host is whoever has been in it the longest. During the game,
press Esc to see who's in, change the bots, or go back to the lobby. The game is
paused for everyone while the host has that menu open.

Without `--host`, only your own computer can connect. Everything uses one TCP
port: 8000, or whatever you choose with `--port`. To share it over the internet,
put it behind something that provides HTTPS and supports WebSockets, such as
Caddy or Tailscale Funnel. In that case, leave out `--host`.

It can also be in a folder of a site, like `/polarslop/`, if the proxy takes that
off the address. That's how it runs in the slop bucket, where all the games share
your name and room.

There are no passwords, so anyone with the address can join. Don't
share a server started with `deno task dev`: it has `--debug` on, which lets any
player reset the game, or take any weapon with the number keys (and -, =, [
and ] for the last four).
