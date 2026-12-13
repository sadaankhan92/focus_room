![Focus Room](/focus_room.jpeg)

# Focus Room

A calm, distraction-free space for deep work. Focus Room pairs a fully customizable Pomodoro timer with immersive room scenes, live ambient soundscapes, a daily task list, session history, and a productivity heatmap — all in a single page, with every bit of data stored locally in your browser.

No accounts. No servers. No paid APIs.

## Highlights

- **Customizable Pomodoro** — set focus, short break, and long break lengths, choose how often long breaks appear, and jump between focus, short, and long modes at any time. Timestamps keep the timer accurate even if the tab sleeps.
- **Four immersive rooms** — Cozy, Rainy, Forest, and Minimalist, each with its own palette, light, particles, and atmosphere.
- **Live ambient audio** — rain on glass, fireplace crackle, forest dawn, ocean waves, café murmur, and a warm focus pad. Everything is synthesized in real time with the Web Audio API, so there are no audio files to download.
- **Daily tasks** — add tasks with a Pomodoro estimate, pick one to focus on, track progress, and carry unfinished work into the next day automatically.
- **Session history & heatmap** — every completed focus session is logged, with a 53-week contribution-style heatmap, streaks, and daily totals.
- **Local-first data** — settings, tasks, sessions, and audio mix persist in `localStorage`. Export a backup, import it later, or reset everything from the settings drawer.

## Run it

Open `index.html` directly in a modern browser, or serve the folder locally for the best experience:

```bash
# Python
python -m http.server 8123

# then visit http://127.0.0.1:8123
```

Any static file server works — there is no build step and there are no dependencies.

> Ambient sound starts after your first interaction, as browsers require a user gesture before playing audio.

## Keyboard shortcuts

| Key | Action |
| --- | --- |
| `Space` | Start or pause the timer |
| `R` | Reset the current timer |
| `S` | Skip to the next session |
| `1` / `2` / `3` | Focus / short break / long break |
| `F` | Toggle immersive mode |
| `M` | Mute or unmute sound |
| `T` | Cycle through room themes |
| `Esc` | Close the drawer, modal, or immersive mode |

Shortcuts are ignored while typing in an input or select.

## Your data

Everything lives under the `focusroom.v1` key in `localStorage`:

- timer and session history
- daily tasks and the active task
- room theme, sound mix, volume, and preferences

Use **Settings → Data** to export a JSON backup, import one, or erase all local data. Nothing ever leaves your device.

## Files

| File | Purpose |
| --- | --- |
| `index.html` | App shell, room scenes, SVG icon sprite, settings drawer, overlays |
| `styles.css` | Design tokens, themes, scene layers, layout, animations, responsive rules |
| `app.js` | State and storage, Web Audio engine, timer, tasks, heatmap, history, settings, events |

## Notes

- Typography uses Fraunces and Inter from Google Fonts when online, with system fallbacks offline.
- Reduced-motion preferences are respected through the in-app **Reduce motion** setting.
- The layout adapts from wide desktop down to small phones, and immersive mode hides everything but the room and timer.
