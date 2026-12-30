"""Friday evening round-up. Adds the week to LOG.md, and writes summary.md for the email.

The email is GitHub's own: .github/workflows/weekly.yml posts summary.md as a comment on the
"Weekly wind report" issue, and GitHub emails the account tagged in it.
"""
import datetime as dt, json, pathlib, time, urllib.request

SITE = "https://rapture-zone.github.io/wind/"
SLOTS = [(2, 45), (3, 45), (9, 50), (10, 50), (14, 45), (15, 45), (21, 50), (22, 50)]  # UTC, as in wind.yml
QLD = dt.timezone(dt.timedelta(hours=10))
TELL = "@Rapture-zone"  # the GitHub account to email
LATE = 2 * 3600        # GitHub gets 2 hours to be late


def when(t, f="%a %d %b, %I:%M%p"):
    return dt.datetime.fromtimestamp(t, QLD).strftime(f).replace(" 0", " ").replace("AM", "am").replace("PM", "pm")


def missed(rows, start, now):
    """Automatic checks that were due and never ran."""
    auto = sorted(r["t"] for r in rows if r["by"] == "schedule")
    out = []
    day = start // 86400 * 86400
    while day < now:
        for h, m in SLOTS:
            t = day + h * 3600 + m * 60
            if t < start or now <= t + LATE:
                continue
            hit = next((a for a in auto if t - 120 <= a < t + LATE), None)
            if hit is None:
                out.append(t)
            else:
                auto.remove(hit)
        day += 86400
    return out


def report(rows, now):
    """(verdict, summary lines, list lines) for the last 7 days."""
    if not rows:
        return "Needs a look", ["The log could not be read, so the updates may have stopped."], []
    start = max(now - 7 * 86400, rows[0]["t"])
    week = [r for r in rows if r["t"] >= start]
    gone = missed(rows, start, now)
    new = [r for r in week if r["result"] == "new"]
    same = [r for r in week if r["result"] == "same"]
    bad = [r for r in week if r["result"] == "failed"]
    auto = [r["t"] for r in rows if r["by"] == "schedule"]
    stopped = now - (auto[-1] if auto else rows[0]["t"]) > 9 * 3600
    if stopped:
        verdict = "Automatic checks have stopped"
    elif rows[-1]["result"] == "failed":
        verdict = "The last check failed"
    else:
        verdict = "All good" if not bad and not gone else "Working, with a few hiccups"
    plural = lambda n, one, many: f"{n} {one if n == 1 else many}"
    lines = [f"{plural(len(new), 'new forecast', 'new forecasts')} put on the map",
             f"{plural(len(same), 'check', 'checks')} found nothing new, which is normal",
             f"{plural(len(bad), 'check', 'checks')} failed",
             f"{plural(len(gone), 'check', 'checks')} never ran"]
    good = [r["t"] for r in rows if r["result"] != "failed"]
    lines.append("Last good check: " + (when(good[-1]) if good else "none"))
    if stopped:
        lines.append("To restart: open the Actions tab, choose Wind forecast, then press Enable workflow (or Run workflow)")
    say = {"new": "New forecast", "same": "Nothing new", "failed": "Failed", "missed": "Never ran"}
    full = sorted([(r["t"], say[r["result"]] + (f" ({r['note']})" if r.get("note") else "")) for r in week] + [(t, say["missed"]) for t in gone])
    return verdict, lines, [f"{when(t)}: {what}" for t, what in full]


def main():
    now = int(time.time())
    try:
        with urllib.request.urlopen(f"{SITE}log/log.json?{now}", timeout=60) as r:
            rows = json.load(r)
    except Exception as e:
        print("could not read the log:", e)
        rows = []
    verdict, lines, full = report(rows, now)
    title = "Week to " + when(now, "%A %d %B %Y")
    bullets = "\n".join("- " + x for x in lines)
    pathlib.Path("summary.md").write_text(f"**{verdict}**\n\n{title}\n\n{bullets}\n\nEvery check: {SITE}log/\n\n{TELL}\n")
    log = pathlib.Path("LOG.md")
    head = "# Wind update log\n\nOne entry a week, newest first. Times are Queensland time.\n"
    past = log.read_text()[len(head):] if log.exists() else ""
    if past.startswith(f"\n## {title}\n"):       # run again on the same day: replace that entry
        end = past.find("\n## ", 5)
        past = past[end:] if end > 0 else ""
    log.write_text(f"{head}\n## {title}\n\n**{verdict}**\n\n{bullets}\n\nEvery check:\n\n" + "\n".join("- " + x for x in full) + "\n" + past)
    print(pathlib.Path("summary.md").read_text())


if __name__ == "__main__":
    main()
