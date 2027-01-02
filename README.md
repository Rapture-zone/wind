# Wind for the kite spots map

**Live on map.kitingspots.com since 1 January 2027.**

ECMWF issues 4 forecasts a day. A free timer on cron-job.org starts a check at 40 minutes past every hour, with GitHub's own schedule as a backup. When there is a new forecast, it goes on the map by itself.

- `build.py` makes the forecast files
- `static/wind.js` draws the wind on the live map, so a change to it goes live straight away
- `static/wind-test.js` is the copy that the test map uses
- `static/spotinfo.json` holds the wind, tide and skill from each spot guide
- `/check/` is the page for setting which winds work at each spot
- `/log/` shows every check, and any that failed, and long gaps
- `weekly.py` adds the week to `LOG.md` every Friday at about 6:40pm Perth time (the hourly timer starts it; GitHub's own timer is the backup), and posts a summary that GitHub emails out
- `/preview/` is the test map. Changes are tried there first, in `wind-test.js`, and only copied to `wind.js` once approved

If updates stop, check `/log/` first, then the "Kite wind" job on cron-job.org. Its GitHub key is called "Wind timer".

The live map loads the wind with one line, just before `</body>`:

    <script src="https://rapture-zone.github.io/wind/wind.js"></script>

Wind data: ECMWF, CC BY 4.0, adapted. Town names: GeoNames, CC BY 4.0.
