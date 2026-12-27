# Cohesion Contract: one look, one feel

The app is one instrument with many rooms. Read this before changing anything a person sees, hears or feels. Home sets the standard for the workspace, and the Horizon chamber sets it for the Alien world.

> Simple in essence. Deep in truth. Like music. (Jesus)
>
> Refine before you remove: keep the depth, one tap away. If a screen says something about a heart that another screen contradicts, one of them is wrong.

## 1. Look

- **The theme reaches into the picture.** Charts, canvases and 3D scenes in the workspace take their colors from `getActiveThemeCanvasPalette()` in `services/themeRuntime.ts`, never from fixed color codes. Redraw when `subscribeActiveTheme` fires. The easy way is `getChartColors()` in `services/chartColors.ts`, which names colors by meaning (heart, breath, attention, goal), with `setChartFont()` and `<CanvasStage themed>`. Live Heartbeat & Rhythm is the example. The Alien world keeps its own dark glass palette in every theme.
- **A color means one thing.**

| Meaning | In the workspace (palette field) | In Alien |
| --- | --- | --- |
| Breath, and the guide | `breathLine` | Sapphire blue |
| The person's own heart | `waveCore`, `waveStops` | Glass and light |
| The zone to aim for | `calmZoneRgb` and its fills | Faint gold outline |
| Goal reached | `goal` | Molten gold |
| Needs attention | `warmthHex` | Not used |

- **Gold in a picture is earned.** Buttons may be gold when the theme's accent is gold. Data may not, until the goal is reached: a dial is gold only while `instrumentJourney.isAtGoal(id)` is true, and a dial that measures something other than its instrument's journey never is. The one exception is the theme's own wave gradient (`waveStops`), which Home's wave uses as approved.
- **A state is not a warning.** The attention color is for poor contact, muscle noise or a beat out of place. A low score, or a body that is revved up, is information: draw it in the heart's softer shade or in ink, and name it in words.
- **Keep it real.** No flat concentric rings as decoration, in any scene, goal moment, replay or heart form. Show depth, material and light, shaped by the person's own beats and breath. A ring stays only when it is the instrument itself, such as a score dial or a real 3D object.
- **Red never means "heart".** A normal pulse is not drawn as an alarm.
- **Clean top.** One line: name, where you are and where the goal is, audio, guide, info, full screen. The living picture is next and the score dial comes after it, never in its place. On a phone the sentence and the main action stay in view and other controls sit behind More. Settings and extra numbers sit below it.
- **One door for look-alikes.** Instruments that answer the same question share a door and become views inside it (`SHARED_DOORS` in `config/instrumentMap.ts`). Each keeps its id, its journey and its address. A new instrument joins an existing door before it gets one of its own.
- **One set of parts.** Cards, wells, buttons, segmented controls and sliders come from `components/shared/ModuleTemplatePrimitives.tsx` and the `heart-*` classes in `index.css`.
- **Type.** Page titles (`h1`, or the `heart-display-font` class) use the theme's own title face. Card and instrument titles, and all other words, use the theme's body face. `font-mono` is only for numbers and readouts. In a canvas, set `ctx.font` with `canvasFont(px)` for words and `canvasFont(px, 'number')` for readouts (`services/themeRuntime.ts`). Sizes are 10, 11, 12, 14, 20 and 24 px, and nothing is under 10. Large hero numbers may be bigger.
- **Outside a canvas,** colors come from the slate, cyan, teal, amber and sky scales or the `--ht-*` variables, never a new hex value in a component.

## 2. Feel

- **Alive, never busy.** Pictures move with the person's real beat and breath. No flashing and no fast-changing text. Numbers settle through `useCalmReadout`. Respect the Calm Motion switch.
- **One breath.** Every pacer reads `breathSessionBridge`, the same guide as the header. No screen runs its own breath clock.
- **One sound world.** Every instrument steers the existing engine through `services/moduleAudioFocus.ts`. It follows the key and scale the person chose. Nothing plays until asked, and mute is one tap.
- **Every sound says "safe".** Jesus's rule: "Don't violate polyvagal theory. No sound should trigger sympathetic activation." It covers music, beats, cues, voices and the arrival:
  - Sounds fade in and out. Nothing starts sharply, cuts off abruptly or jumps in loudness.
  - Tones are warm and mid-range, with the gentle rise and fall of a kind voice. No shrill highs, no deep rumble, and no buzzy sawtooth or square waves unless filtered soft.
  - An unsteady heart sounds unsteady, as an invitation back. Jesus's rule: "A decoherence state should sound accordingly but with the goal obviously to bring people back into coherence not startle them away." Let the music grow sparser, more distant and unresolved, always soft and in key, so a person hears where home is. As the heart settles, the notes gather and resolve, a little at each step. It never turns harsh.
  - Nothing speeds up to push a person. Pace follows the breath or the real heart.
  - No alarms, buzzers or countdown beeps. Losing the goal or the strap is quiet.
- **Real beats only.** A beat that is seen, heard or felt is a measured beat, never a timer.

## 3. The arrival

Reaching a goal feels the same everywhere:

1. The music hushes with a slow fade, never a sudden silence.
2. Gold spreads slowly from the heart outward. It moves through the form itself, not as flat rings drawn around it.
3. One full chord swells in softly. It stands out because the music has made room, not because it is loud. It plays once per arrival.
4. While the goal is held, the picture stays gold and quietly alive.
5. When it is lost, the gold fades. There is no failure sound and no warning.

Each instrument fires it on its own goal, not on breathing coherence by default. All of them call the same shared function once it exists. With Calm Motion on, the gold fades in without spreading.

## 4. The path

- One session is saved once and shown in two places: the instrument's own journey and the Journey tab. Demo sessions never count.
- One idea has one name on every screen. The Intuitive lens uses plain words for all of it.
- A new feature goes where `tests/shellOrganization.test.ts` and the instrument map put it. No new tabs or header buttons.

## 5. Before merging

1. Put the screen next to Home (or next to Horizon for Alien), in one Night theme and one Day theme, on a phone and on a desktop. It should look like the same app.
2. Can a person tell the goal within five seconds, and tell when they have reached it?
3. `tests/cohesion.test.ts` passes. It holds the count of fixed colors and tiny text at today's level. Lower the limits when you clean something up. Never raise them.
