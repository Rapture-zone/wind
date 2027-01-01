"""Turns the free ECMWF forecast into small files that the kite map can read.

Runs on GitHub every hour (see .github/workflows/wind.yml). ECMWF makes 4 forecasts a day. Every run puts the site online again, so that the log is complete.

Output, in site/:
  manifest.json            which forecast this is, and the times it covers
  wind.js, spotinfo.json   copied from static/ (the overlay, and the wind each guide asks for)
  log/                     a page showing every check, and any that failed, and long gaps
  preview/                 a copy of the live map with the wind on it
  <run>/<n>/spots.bin      wind at each kite spot (n counts through the times)
  <run>/<n>/0_0_0.bin      the whole world, a point each 1 degree
  <run>/<n>/1_<y>_<x>.bin  a point each 0.3 degrees, tiles of 60 degrees
  <run>/<n>/2_<y>_<x>.bin  a point each 0.1 degrees, tiles of 20 degrees
  <run>/<n>/p.bin          sea level pressure, a point each 1 degree
"""
import datetime as dt, functools, gzip, json, os, pathlib, re, shutil, sys, tempfile, time, urllib.request
import numpy as np
from scipy.ndimage import uniform_filter

SITE = "https://rapture-zone.github.io/wind/"
LIVE = "https://raw.githubusercontent.com/Rapture-zone/Rapture-Kite-Spots/main/"
MAP = "https://map.kitingspots.com/"
OUT = pathlib.Path("site")
KEEP = pathlib.Path("data")    # the last forecast, kept between runs so a design change needs no download
PARAMS = ["10u", "10v", "10fg", "msl"]
STEP, AHEAD = 3, 45      # hours between times, and hours kept past now
UNIT = 0.4               # metres a second for each count, for wind and gusts
NX, NY = 3600, 1801      # 0.1 degree grid: 180W to 179.9E, 90N to 90S
UTC = dt.timezone.utc


def pick(now, run):
    """Forecast steps from just before now to AHEAD hours after it."""
    age = (now - run).total_seconds() / 3600
    first = max(STEP, int(age // STEP) * STEP)   # gusts start at the first step, not at 0
    first = max(STEP, first - STEP)  # one more, so a card can start at the fixed time before now
    return list(range(first, int((age + AHEAD) // STEP) * STEP + 1, STEP))


SOURCES = ("google", "ecmwf", "aws")


@functools.lru_cache(None)
def client(source, resol):
    """A downloader that gives up on a bad connection in seconds, so the next mirror gets a go."""
    from ecmwf.opendata import Client
    c = Client(source=source, model="ifs", resol=resol, maximum_retries=3, retry_after=5, use_server_retry_after=False)
    c.session.request = functools.partial(c.session.request, timeout=60)
    return c


def fetch(resol, first, **request):
    """Get one time from the first mirror that delivers it, starting with the one that worked last."""
    for turn in range(3):
        for source in sorted(SOURCES, key=lambda s: s != first[0]):
            try:
                client(source, resol).retrieve(**request)
                first[0] = source
                return source
            except Exception as e:
                print(f"{source} failed: {type(e).__name__} {str(e)[:200]}", flush=True)
        time.sleep(20)
    sys.exit("No mirror could deliver the forecast")


def find(now):
    """The newest forecast that is ready, 9 km first, then 25 km, trying each mirror."""
    problems = []
    for resol in ("0p1", "0p25"):
        for source in SOURCES:
            try:
                run = client(source, resol).latest(type="fc", levtype="sfc", step=66, param=PARAMS).replace(tzinfo=UTC)
                if (now - run).total_seconds() > 20 * 3600:
                    raise RuntimeError(f"newest forecast is old: {run}")
                return source, run, resol
            except Exception as e:
                problems.append(f"{resol} {source}: {e}")
                print("skipped", problems[-1])
    sys.exit("No forecast could be found:\n" + "\n".join(problems))


def published(path, otherwise):
    """A JSON file as it is online now. The query makes sure an old copy is not served."""
    try:
        with urllib.request.urlopen(f"{SITE}{path}?{int(time.time())}", timeout=30) as r:
            return json.load(r)
    except Exception as e:
        print("could not read", path, "-", e)
        return otherwise


def read(path):
    """GRIB messages as {name: grid}, on the 0.1 degree grid with 180W first and north at the top."""
    import eccodes as ec
    out = {}
    with open(path, "rb") as f:
        while (m := ec.codes_grib_new_from_file(f)) is not None:
            nx, ny = ec.codes_get(m, "Ni"), ec.codes_get(m, "Nj")
            a = ec.codes_get_values(m).reshape(ny, nx).astype("f4")
            if ec.codes_get(m, "jScansPositively"):
                a = a[::-1]
            west = ec.codes_get(m, "longitudeOfFirstGridPointInDegrees")
            a = np.roll(a, round(((west + 180) % 360) / (360 / nx)), axis=1)
            name = ec.codes_get(m, "shortName")
            out["10fg" if name.startswith("10fg") else name] = finer(a)
            ec.codes_release(m)
    return out


def finer(a):
    if a.shape == (NY, NX):
        return a
    ny, nx = a.shape
    y, x = np.arange(NY) * (ny - 1) / (NY - 1), np.arange(NX) * nx / NX
    j, i = np.minimum(y.astype(int), ny - 2), x.astype(int)
    b, c = (y - j)[:, None].astype("f4"), (x - i)[None].astype("f4")
    k = (i + 1) % nx
    return (a[j][:, i] * (1 - c) + a[j][:, k] * c) * (1 - b) + (a[j + 1][:, i] * (1 - c) + a[j + 1][:, k] * c) * b


def coarser(a, n):
    return uniform_filter(a, n if n % 2 else n + 1, mode=("nearest", "wrap"))[::n, ::n]


def pack(planes, dtype="u1"):
    """Store the change from one point to the next, which squashes far better."""
    raw = b"".join(np.diff(p.astype(dtype), axis=1, prepend=np.zeros((p.shape[0], 1), dtype)).tobytes() for p in planes)
    return gzip.compress(raw, 9, mtime=0)


def counts(u, v, g):
    c = lambda a: np.clip(np.round(a / UNIT) + 128, 0, 255)
    return [c(u), c(v), np.clip(np.round(g / UNIT), 0, 255)]


def tiles(folder, level, grids, size=200):
    grids = [np.concatenate([g, g[:, :1]], axis=1) for g in grids]
    ny, nx = grids[0].shape
    for y in range((ny - 1) // size):
        for x in range((nx - 1) // size):
            part = [g[y * size:y * size + size + 1, x * size:x * size + size + 1] for g in grids]
            (folder / f"{level}_{y}_{x}.bin").write_bytes(pack(counts(*part)))


def at(a, lat, lon):
    y, x = (90 - lat) * 10, ((lon + 180) % 360) * 10
    j, i = np.minimum(y.astype(int), NY - 2), x.astype(int) % NX
    b, c, k = y - y.astype(int), x - x.astype(int), (i + 1) % NX
    return (a[j, i] * (1 - c) + a[j, k] * c) * (1 - b) + (a[j + 1, i] * (1 - c) + a[j + 1, k] * c) * b


def write_step(folder, f, lat, lon):
    folder.mkdir(parents=True, exist_ok=True)
    wind = [f["10u"], f["10v"], f["10fg"]]
    tiles(folder, 2, wind)
    tiles(folder, 1, [coarser(a, 3) for a in wind])
    world = [coarser(a, 10) for a in wind]
    (folder / "0_0_0.bin").write_bytes(pack(counts(*[np.concatenate([a, a[:, :1]], axis=1) for a in world])))
    p = coarser(f["msl"], 10) / 10                       # tenths of a hectopascal
    (folder / "p.bin").write_bytes(pack([np.concatenate([p, p[:, :1]], axis=1).round()], "<u2"))
    (folder / "spots.bin").write_bytes(pack([c.reshape(1, -1) for c in counts(*[at(a, lat, lon) for a in wind])]))


def live(path):
    with urllib.request.urlopen(LIVE + path, timeout=60) as r:
        return r.read().decode("utf-8-sig")


def spots():
    s = live("data/spotsspota_all_1.js")
    return json.loads(s[s.index("{"):s.rindex("}") + 1])["features"]


INSTAGRAM = """// Instagram button, top right
var insta = L.control({position:'topright'});
insta.onAdd = function(){
  var box = L.DomUtil.create('div','leaflet-bar');
  box.innerHTML = '<a href="https://www.instagram.com/kitingspots/" target="_blank" rel="noopener" aria-label="Rapture on Instagram, opens in a new tab" style="display:flex;align-items:center;gap:7px;width:auto;height:32px;padding:0 11px;color:#002a4a;font:600 14px Inter,system-ui,sans-serif;text-decoration:none;white-space:nowrap"><span class="fa fa-camera" aria-hidden="true"></span>Instagram</a>';
  L.DomEvent.disableClickPropagation(box);
  return box;
};
insta.addTo(map);
"""


def preview():
    """A copy of the live map with the wind on it, for trying changes out."""
    s = live("index.html")
    s = re.sub(r'(src|href)="((?:js|css|data)/)', rf'\1="{MAP}\2', s)
    s = s.replace("map.setMaxBounds(AU_BOUNDS.pad(0.15));", "")
    s = s.replace("<head>", '<head>\n<meta name="robots" content="noindex">', 1)
    # names tried here before they go on the live map
    names = {}   # such as "vic/point-impossible/": "Point Impossible Beach"
    s = re.sub(r'(<script src="[^"]*spotsspota_all_1\.js"></script>)', lambda m: m[1] + "\n<script>for(const f of json_spotsspota_all_1.features)for(const[u,n]of Object.entries(" + json.dumps(names) + "))if(String(f.properties.url).endsWith('/'+u))f.properties.name=n</script>", s)
    # being tried here: an Instagram button in the top right corner
    s = s.replace("// Fit to data bounds", INSTAGRAM + "\n// Fit to data bounds", 1)
    # the test map runs wind-test.js, so changes can be looked at before they are copied to wind.js, which the live map runs
    s = re.sub(r'<script src="[^"]*/wind\.js[^"]*"></script>\s*', "", s)
    s = s.replace("</body>", f'<script src="../wind-test.js?{int(time.time())}"></script>\n</body>')   # the number stops browsers showing an old copy
    (OUT / "preview").mkdir(parents=True, exist_ok=True)
    (OUT / "preview/index.html").write_text(s)


def set_winds():
    """Put the winds set by hand (static/check/answers.txt) into spotinfo.json."""
    name = lambda d: ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"][round(d / 22.5) % 16]
    info, n = json.loads((OUT / "spotinfo.json").read_text()), 0
    for g, what in re.findall(r"^(\S+) (any|\d+-\d+)", (OUT / "check/answers.txt").read_text(), re.M):
        if g + "/" not in info:
            print("no such spot:", g)
            continue
        a, b = (0, 360) if what == "any" else map(int, what.split("-"))
        info[g + "/"].update(set=[a, b], wind="any direction" if what == "any" else f"{name(a)} round to {name(b)}")
        n += 1
    # winds from the guide that count as well
    for g, x in json.loads((OUT / "check/also.json").read_text()).items():
        if info[g]["wind"] != "any direction":
            info[g].update(also=x["arcs"], wind=info[g]["wind"] + (", also " + x["say"] if x["say"] else ""))
    (OUT / "spotinfo.json").write_text(json.dumps(info, ensure_ascii=False, separators=(",", ":")))
    print(n, "spots have their wind set by hand")


def put_together(kept, now):
    """Fill site/ from the forecast in data/, plus everything in static/."""
    shutil.rmtree(OUT, ignore_errors=True)
    shutil.copytree(KEEP / kept["run"], OUT / kept["run"])
    shutil.copytree("static", OUT, dirs_exist_ok=True)
    set_winds()
    preview()
    (OUT / "manifest.json").write_text(json.dumps({
        "run": kept["run"], "resol": kept["resol"], "made": int(now.timestamp()), "unit": UNIT, "every": STEP,
        "times": kept["times"], "spots": [w[0] for w in kept["where"]]}, separators=(",", ":")))


def update(now, kept):
    """Bring data/ up to date. Returns the forecast to show, and whether it had to be downloaded."""
    source, run, resol = find(now)
    name = run.strftime("%Y%m%d%H")
    where = [[str(p["properties"]["fid"]), *p["geometry"]["coordinates"][:2]] for p in spots()]
    # a mirror can lag behind, so never swap to an older forecast than the one already held
    if kept and kept["where"] == where and (kept["run"] > name or kept["run"] == name and kept["resol"] == resol):
        print("nothing newer than", kept["run"])
        return kept
    return download(source, run, name, resol, now, where)


def main():
    now = dt.datetime.now(UTC)
    kept = json.loads((KEEP / "kept.json").read_text()) if (KEEP / "kept.json").exists() else None
    shown = published("manifest.json", {}).get("run")
    row = {"t": int(now.timestamp()), "by": os.environ.get("EVENT", "by hand")}
    try:
        got = update(now, kept)
        row["result"] = "same" if got["run"] == shown else "new"
    except (Exception, SystemExit) as e:
        print("FAILED:", e)
        got = kept if (KEEP / "kept.json").exists() else None
        row.update(result="failed", note=(" ".join(str(e).split()) or type(e).__name__)[:200])
    if got:
        row["run"] = got["run"]
        put_together(got, now)
        row["took"] = int((dt.datetime.now(UTC) - now).total_seconds())
        rows = published("log/log.json", [])
        (OUT / "log/log.json").write_text(json.dumps((rows + [row])[-400:], separators=(",", ":")))
    if "GITHUB_OUTPUT" in os.environ:
        with open(os.environ["GITHUB_OUTPUT"], "a") as f:
            f.write(f"result={row['result']}\nready={'yes' if got else ''}\n")
    print("result:", row)


def download(source, run, name, resol, now, where):
    steps = pick(now, run)
    print(f"building {name} at {resol} from {source}, hours {steps[0]} to {steps[-1]}", flush=True)
    lon, lat = np.array([w[1:] for w in where], float).T
    shutil.rmtree(KEEP, ignore_errors=True)
    first = [source]

    for n, step in enumerate(steps):
        with tempfile.TemporaryDirectory() as t:
            path = os.path.join(t, "f.grib2")
            used = fetch(resol, first, date=run.strftime("%Y%m%d"), time=run.hour, type="fc", levtype="sfc",
                         step=step, param=PARAMS, target=path)
            f = read(path)
        missing = set(PARAMS) - set(f)
        if missing:
            sys.exit(f"hour {step} has no {missing}")
        write_step(KEEP / name / str(n), f, lat, lon)
        print("done hour", step, "from", used, flush=True)
    times = [int((run + dt.timedelta(hours=s)).timestamp()) for s in steps]
    kept = {"run": name, "resol": resol, "times": times, "where": where}
    (KEEP / "kept.json").write_text(json.dumps(kept))
    return kept


if __name__ == "__main__":
    main()
