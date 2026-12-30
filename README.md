# Wind for the kite spots map

Every 3 hours this checks for a new ECMWF forecast, cuts it into small files and puts them online for map.kitingspots.com. ECMWF issues 4 forecasts a day, so some checks find nothing new.

- `build.py` makes the forecast files
- `static/wind.js` draws the wind on the map
- `static/spotinfo.json` holds the wind, tide and skill from each spot guide
- `/preview/` is a copy of the live map with the wind on it, for trying changes out

The live map needs one line, just before `</body>`:

    <script src="https://rapture-zone.github.io/wind/wind.js"></script>

Wind data: ECMWF, CC BY 4.0, adapted. Town names: GeoNames, CC BY 4.0.
