# The HeART App

See, hear and train your heartbeat, live. The HeART App reads a Bluetooth heart strap, your camera or your taps, and turns each beat into waves, sound and breath guidance you can practice with.

**Open it:** https://wademan15.github.io/The-Heart-App/

## What you need

- **Browser:** Chrome or Edge on Android, Windows, macOS, Linux or ChromeOS for a Bluetooth strap. iPhone and iPad browsers have no web Bluetooth.
- **Sensor:** a Polar H10 gives the raw heart signal and chest motion. Any standard Bluetooth heart-rate strap gives heart rate and, where the strap sends it, beat timing.
- **No sensor:** a built-in demo heart runs until you connect one, marked DEMO.

## The five tabs

| Tab | What it is for |
| --- | --- |
| Home | Your heart and breath right now, with one overall balance reading |
| Alien | A full-screen place to breathe with your heartbeat in light and sound |
| Lab | Every instrument, grouped into suites |
| Journey | Your past sessions, recordings and personal best breathing pace |
| You | Wording, signal sources, sound and haptics |

## The training score

With a breathing guide running, the score is how much of your heart's movement follows the guide. The training score was checked on [208 public recordings](https://doi.org/10.5281/zenodo.23820925) (CC BY 4.0) of 35 people breathing with a guide.

## Install it and use it offline

Use the install button in the browser's address bar or menu. On iPhone and iPad, tap Share, then Add to Home Screen. After the first visit has finished loading, the app opens without internet. Sounds and backdrops are kept the first time you use them. Live space weather needs a connection.

Opening the site with `?nosw` removes the offline copy.

## Run it

Node 22 is what the checks use.

```sh
npm ci
npm run dev
```

Before every commit, all three must pass:

```sh
npm run typecheck
npm test
npm run build
```

## Deploys and updates

Every push to `main` deploys to GitHub Pages. The footer shows the build time and commit. An open app picks up a new version by itself when it is idle, or offers a small Update button. It never reloads during a session.

## Rules for changing the code

- [AGENTS.md](AGENTS.md): how work is done here
- [Performance contract](docs/PERFORMANCE_CONTRACT.md): graphics, workers, styling, offline and updates
- [DSP and hardware contract](docs/DSP_AND_HARDWARE_CONTRACT.md): the strap link and the heart math

## Where your data lives

In your browser, on your device. There is no account and no server. The app contacts NOAA for live space weather.

## Credits

- Nature sounds: [sources and licenses](public/audio/soundscapes/LICENSES.md)
- Instrument samples: [sources and licenses](public/audio/instruments/LICENSES.md)
- Spoken guide voices: [how they were made](public/audio/voices/LICENSES.md)
- Fonts, SIL Open Font License: [families and license](public/fonts/LICENSES.md)
