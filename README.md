# Wind for the kite spots map

ECMWF issues 4 forecasts a day. This checks about 15 minutes after each one lands, with a backup check an hour later, then cuts the forecast into small files and puts them online for map.kitingspots.com. In Queensland time the checks are 7:50am, 12:45pm, 7:50pm and 12:45am, plus the backups.

- `build.py` makes the forecast files
- `static/wind.js` draws the wind on the map
- `static/spotinfo.json` holds the wind, tide and skill from each spot guide
- `/log/` shows every check, and any that failed or never ran
- `weekly.py` adds the week to `LOG.md` every Friday at 7:15pm Queensland time, and posts a summary that GitHub emails out
- `/preview/` is a copy of the live map with the wind on it, for trying changes out

The live map needs one line, just before `</body>`:

    <script src="https://rapture-zone.github.io/wind/wind.js"></script>

Wind data: ECMWF, CC BY 4.0, adapted. Town names: GeoNames, CC BY 4.0.
