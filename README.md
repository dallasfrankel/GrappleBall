# Grapple Ball

A 2.5D physics game built with [three.js](https://threejs.org/). Two players
swing around mid-air grapple points to smash an oversized ball into the
opponent's goal. Rendered in 3D, played entirely in the x/y plane.

You are **blue** on the left. An AI opponent plays **orange** on the right.

## Controls

| Input | Action |
| --- | --- |
| Hold **left mouse** | Grapple to the point under your cursor |
| **A** / **D** | Run on the ground; swing around your grapple point in the air |
| **Space** | Jump |
| **Esc** | Pause |

The grapple anchor is wherever you click — a fixed point in the air, not a
surface. Rope length is capped at 35% of the arena height, so a click beyond
range anchors at maximum reach along that direction instead of failing.

Holding **A** or **D** while grappled applies force perpendicular to the rope,
which drives continuous circulation around the anchor. Full loops are possible,
and that is how you build the speed needed for a hard shot. Kicks are pure
physics: your closing speed transfers into the ball with a punch multiplier, so
a fast swing sends it flying.

To score, the **entire ball** must cross the goal line, and it only enters the
mouth if it fits between both crossbars.

## Running it

```bash
npm install
npm run dev
```

Then open http://localhost:5173. `npm run build` produces a static bundle in
`dist/`.

## How it works

Everything lives in [`src/main.js`](src/main.js).

The physics is hand-rolled rather than using a physics engine, since every body
is a sphere or an axis-aligned wall. Positions and velocities are `Vector2`s in
the x/y plane; the third dimension is purely presentational. The grapple is a
rigid pendulum constraint — position is snapped back to rope length and outward
velocity is removed — and the simulation runs three fixed substeps per frame so
fast swings cannot tunnel through walls.

Movement uses Quake-style acceleration, which caps speed gained from *running*
but never clamps momentum earned from swinging. That distinction is what makes
a well-built swing carry into the ball.

The AI is not scripted and gets no physics privileges. It plays through the same
virtual inputs a human uses (move, jump, grapple to a point) and runs through
the identical physics function, bound by the same gravity, rope limit and swing
force. Its logic splits in two: `botThink` decides where it wants to be on a
reaction timer, and `botDrive` converts that intent into keypresses — including
throwing a rope up-and-forward and letting the pendulum carry it when it needs
height. Difficulty lives in the `AI_TUNE` object; raising `react` and `aim`
makes it more forgiving.

## Debug hooks

Query parameters, inert during normal play:

- `?autoplay` — skip the menu
- `?debug` — overlay a live readout of ball, bot and score state
- `?sim=SECONDS` — run the fixed-step simulation synchronously with no
  rendering, then report the result. Useful for measuring AI strength without
  playing a match: `?sim=90&debug` plays 90 seconds against an idle human.
