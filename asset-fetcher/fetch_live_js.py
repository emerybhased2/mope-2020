#!/usr/bin/env python3
"""Fetch all publicly accessible mope.io JavaScript: live site + Arquivo.pt archive.

  python3 fetch_live_js.py --out DIR [--workers 75] [--archive-years 2017-2025] [--html-years 2020]
                           [--verify-original original/untouched-2020-snapshot/MANIFEST.json]

LIVE (unchanged behaviour, now saved under DIR/live/<host>/<path>)
  Starts at the live HTML, collects <script src>, <link rel=modulepreload|preload|stylesheet>, then follows
  static/dynamic `import`, `new URL(..., import.meta.url)`, `importScripts()`, `script.src = "x.js"` loaders and
  "./x.js"-style strings, resolving each against the file that references it. Every path discovered in the
  archive is also probed on the live hosts (mope.io, www.mope.io, s3.mope.io) - the result (200 / 403 / 404 /
  html-fallback) is recorded either way.

ARCHIVE (new) saved under DIR/archive/<14-digit-timestamp>/<host>/<path>
  Sweeps the Arquivo.pt CDX index for mope.io, www.mope.io, s3.mope.io and beta.mope.io. The CDX API silently caps
  a response at ~1000 rows, so each year is split into smaller date windows until no window is truncated.
  JavaScript captures (javascript mime or .js/.mjs path) are downloaded raw (`id_` replay = unmodified bytes).
  Captures with the same URL+digest are fetched once; the rest are listed as `duplicate`. Archived index pages for
  --html-years are parsed (without being saved) to find referenced scripts; scripts that were referenced but never
  captured (e.g. the 2020 `client.js?x=<timestamp>` loader) are listed as `not-archived`.

POLICY (unchanged): unauthenticated GET only. 401/403/404 are final, never retried, never worked around.
  Retries with exponential backoff only for network errors, 429, 5xx. HTML served for a script path (SPA fallback,
  archive error page) is rejected. Existing files are never overwritten (a differing file => `conflict`).
  --out inside original/ (or any `untouched-2020-snapshot` folder) is refused.

OUTPUT in DIR: MANIFEST.json {summary, files[]}, fetch.log (JSONL), GRAPH.json (live import graph), progress on stderr.
Each manifest file entry: source (live|arquivo), sourceUrl, archiveTimestamp, localPath, status, bytes, sha256,
contentType, duplicateOf, discoveredFrom, replayUrl, matchesUntouchedOriginal.
"""
import argparse, collections, datetime as dt, hashlib, importlib.util, json, pathlib, re, sys, threading, time
import urllib.parse

_spec = importlib.util.spec_from_file_location("fetch_assets", pathlib.Path(__file__).with_name("fetch_assets.py"))
fa = importlib.util.module_from_spec(_spec); _spec.loader.exec_module(fa)

ALLOWED = {"mope.io", "www.mope.io", "s3.mope.io", "beta.mope.io"}
LIVE_HOSTS = ["mope.io", "www.mope.io", "s3.mope.io"]
ARCHIVE_HOSTS = ["mope.io", "www.mope.io", "s3.mope.io", "beta.mope.io"]
CDX_CAP = 990  # Arquivo.pt returns at most ~999 rows per request; at/above this a window is treated as truncated
# import x from "a.js" | import "a.js" | import("a.js") | export ... from "a.js" | new URL("a.js", import.meta.url)
IMPORT_RES = [
    re.compile(r"""(?:\bfrom|\bimport)\s*\(?\s*["']([^"'\s]+?\.(?:m?js)(?:\?[^"'\s]*)?)["']"""),
    re.compile(r"""new\s+URL\(\s*["']([^"'\s]+?)["']\s*,\s*import\.meta\.url"""),
    re.compile(r"""["']((?:\.{1,2}/|/)[A-Za-z0-9_./~@-]+?\.m?js)["']"""),
    # dynamic loaders: script.src = 'client.js?x=' + Date.now() | importScripts("a.js", "b.js")
    re.compile(r"""\.src\s*=\s*["']([^"']+?\.m?js)(?:\?[^"']*)?["']"""),
    re.compile(r"""importScripts\(\s*["']([^"']+?\.m?js)["']"""),
]
HTML_REF = re.compile(r"""(?:src|href)\s*=\s*["']([^"']+?\.(?:m?js|css))(?:\?[^"']*)?["']""", re.I)
HTML_LOADER = IMPORT_RES[3]  # inline <script> blocks in HTML create scripts via .src = "..."
ERROR_PAGE = re.compile(rb"^\s*(<!doctype html|<html)", re.I)


# ---------------------------------------------------------------- reference discovery (existing, extended)
def resolve(base_url, ref):
    u = urllib.parse.urljoin(base_url, ref)
    p = urllib.parse.urlparse(u)
    if p.scheme not in ("http", "https") or p.hostname not in ALLOWED:
        return None
    # collapse dot segments the same way fetch_assets.norm does; drop query/fragment (identity = path)
    return f"https://{p.hostname}/" + (fa.norm(p.path) or "")


def refs(url, text):
    out = set()
    is_html = url.endswith(("/", ".html")) or not pathlib.PurePosixPath(urllib.parse.urlparse(url).path).suffix
    pats = [HTML_REF, HTML_LOADER] if is_html else IMPORT_RES
    for rx in pats:
        for m in rx.findall(text):
            r = resolve(url, m)
            if r and r.endswith((".js", ".mjs", ".css")): out.add(r)
    return out


def status_word(st):
    if st == 200: return "downloaded"
    if st in (401, 403): return "forbidden"
    if st in (404, 410): return "not-found"
    if st == 400: return "bad-request"
    if st == 429: return "rate-limited"
    if st == 0: return "network-error"
    if isinstance(st, int) and st >= 500: return "server-error"
    return str(st)  # html-fallback, conflict, unsafe-path, archive-error-page ...


# ---------------------------------------------------------------- fetcher: per-host limits + progress
class JsFetcher(fa.Fetcher):
    def __init__(self, out, workers, delay, retries, timeout, per_host):
        super().__init__(out, workers, delay, retries, timeout)
        self.per_host, self._sems, self._semlock = per_host, {}, threading.Lock()
        self.stats = collections.Counter(); self.phase, self.total, self.t0 = "init", 0, time.time()

    def _sem(self, host):
        with self._semlock:
            if host not in self._sems: self._sems[host] = threading.BoundedSemaphore(self.per_host)
            return self._sems[host]

    def get(self, url):  # same retry/backoff as the base class, plus a per-host concurrency cap
        with self._sem(urllib.parse.urlparse(url).hostname or ""):
            self.stats["requests"] += 1
            return super().get(url)

    def on_retry(self, url, attempt, reason):
        super().on_retry(url, attempt, reason)
        with self.lock: self.stats["retries"] += 1

    def count(self, status, nbytes=0):
        with self.lock:
            self.stats["done"] += 1; self.stats["bytes"] += nbytes
            self.stats["ok" if status == "downloaded" else "other"] += 1

    def progress_loop(self, interval, stop):
        while not stop.wait(interval): self.print_progress()

    def print_progress(self):
        s = self.stats
        print(f"[{time.time()-self.t0:6.1f}s] {self.phase:<18} done {s['done']}/{self.total or '?'}  ok {s['ok']}  "
              f"other {s['other']}  requests {s['requests']}  retries {s['retries']}  {s['bytes']/1e6:.2f} MB", file=sys.stderr, flush=True)

    def phase_start(self, name, total):
        self.phase, self.total = name, total
        self.stats["done"] = 0
        self._log(event="phase", phase=name, total=total); self.print_progress()


# ---------------------------------------------------------------- archive (Arquivo.pt)
def parse_years(spec):
    a, _, b = spec.partition("-"); return list(range(int(a), int(b or a) + 1))


def cdx_sweep(F, base, hosts, years):
    """All CDX rows for hosts x years. Windows that hit the row cap are split in half until none is truncated."""
    def ts(d): return d.strftime("%Y%m%d%H%M%S")
    wins = [(h, dt.datetime(y, 1, 1), dt.datetime(y, 12, 31, 23, 59, 59)) for h in hosts for y in years]
    rows, failed = {}, []
    while wins:
        def q(w):
            h, a, b = w
            u = f"{base}/wayback/cdx?url={h}/*&output=json&from={ts(a)}&to={ts(b)}&limit=100000"
            st, body, _ = F.get(u)
            return w, st, body
        nxt = []
        for w, st, body in F.pool.map(q, wins):
            if st != 200: failed.append({"host": w[0], "from": ts(w[1]), "to": ts(w[2]), "status": st}); continue
            part = [json.loads(l) for l in body.decode("utf-8", "replace").splitlines() if l.strip().startswith("{")]
            span = (w[2] - w[1]).total_seconds()
            if len(part) >= CDX_CAP and span > 1:  # truncated -> split
                mid = w[1] + (w[2] - w[1]) / 2
                nxt += [(w[0], w[1], mid.replace(microsecond=0)), (w[0], mid.replace(microsecond=0) + dt.timedelta(seconds=1), w[2])]
            else:
                for r in part: rows[(r["timestamp"], r["url"])] = r
        wins = nxt
    return list(rows.values()), failed


def is_js(r):
    path = urllib.parse.urlparse(r["url"]).path
    return r.get("status") == "200" and ("javascript" in r.get("mime", "") or "ecmascript" in r.get("mime", "")
                                         or path.endswith((".js", ".mjs")))


def host_path(url):
    p = urllib.parse.urlparse(url); return p.hostname, fa.norm(p.path)


def archive_capture(F, base, group, subdir="archive"):
    """Try captures of one (url,digest) group in time order until one downloads. Returns (attempt entries, group)."""
    attempts = []
    for r in group:
        replay = f"{base}/noFrame/replay/{r['timestamp']}id_/{r['url']}"
        st, body, ct = F.get(replay)
        ok = st == 200 and len(body) > 0
        if ok and ERROR_PAGE.match(body[:200]) and "html" not in r.get("mime", ""):
            ok, st = False, "archive-error-page"
        host, rel = host_path(r["url"])
        e = {"source": "arquivo", "sourceUrl": r["url"], "archiveTimestamp": r["timestamp"], "replayUrl": replay,
             "status": status_word(st), "bytes": len(body) if ok else 0, "contentType": ct, "digest": r.get("digest"),
             "localPath": None, "sha256": None, "duplicateOf": None, "discoveredFrom": "arquivo-cdx"}
        if ok:
            e["sha256"] = hashlib.sha256(body).hexdigest()
            if not rel: e["status"] = "unsafe-path"
            else:
                dest = (F.out / subdir / r["timestamp"] / host / rel).resolve()
                if F.out not in dest.parents: e["status"] = "unsafe-path"
                else:
                    if dest.exists() and hashlib.sha256(dest.read_bytes()).hexdigest() != e["sha256"]:
                        q = hashlib.sha256(urllib.parse.urlparse(r["url"]).query.encode()).hexdigest()[:8]
                        dest = dest.with_name(dest.name + f".q{q}")  # same path+timestamp, different query/content
                    if dest.exists() and hashlib.sha256(dest.read_bytes()).hexdigest() != e["sha256"]:
                        e["status"] = "conflict"
                    else:
                        dest.parent.mkdir(parents=True, exist_ok=True); dest.write_bytes(body)
                        e["localPath"] = str(dest.relative_to(F.out))
        F._log(**{k: v for k, v in e.items() if k not in ("replayUrl",)})
        F.count(e["status"], e["bytes"]); attempts.append(e)
        if e["status"] == "downloaded": break
    return attempts, group


# ---------------------------------------------------------------- live (existing crawl, extended)
def live_job(F, u):
    p = urllib.parse.urlparse(u)
    rec, data = F.fetch(f"https://{p.hostname}", p.path, subdir="live")
    F.count(status_word(rec["status"]), rec["bytes"])
    return u, rec, data


def live_entry(u, rec, discovered):
    st = status_word(rec["status"])
    return {"source": "live", "sourceUrl": u, "archiveTimestamp": None, "replayUrl": None, "status": st,
            "bytes": rec.get("bytes", 0), "contentType": rec.get("type"), "localPath": rec.get("path"),
            "sha256": rec.get("sha256"), "duplicateOf": None, "discoveredFrom": discovered}


def guard_out(out):
    out = out.resolve(); repo = pathlib.Path(__file__).resolve().parent.parent
    if "untouched-2020-snapshot" in out.parts or (repo / "original") == out or (repo / "original") in out.parents:
        sys.exit(f"refusing --out {out}: output must never go inside original/ (untouched archive)")


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--out", required=True)
    ap.add_argument("--start", default="https://mope.io/")
    ap.add_argument("--workers", type=int, default=75)
    ap.add_argument("--per-host-limit", type=int, default=75, help="max simultaneous requests to one host")
    ap.add_argument("--delay", type=float, default=0.0, help="min seconds between request starts (0 = none)")
    ap.add_argument("--retries", type=int, default=4)
    ap.add_argument("--timeout", type=int, default=60)
    ap.add_argument("--max-files", type=int, default=500, help="cap on live crawl size")
    ap.add_argument("--no-live", action="store_true"); ap.add_argument("--no-archive", action="store_true")
    ap.add_argument("--archive-years", default="2017-2025", help="CDX years to sweep for JavaScript, e.g. 2020 or 2017-2025")
    ap.add_argument("--html-years", default="2020", help="years whose archived index pages are parsed for script references")
    ap.add_argument("--arquivo-base", default="https://arquivo.pt")
    ap.add_argument("--archive-hosts", default=",".join(ARCHIVE_HOSTS), help="comma-separated hosts to sweep in the CDX index")
    ap.add_argument("--verify-original", help="MANIFEST.json of original/untouched-2020-snapshot (read-only comparison)")
    ap.add_argument("--progress-interval", type=float, default=5.0)
    ap.add_argument("--allow-host", action="append", default=[], help="extra allowed hosts (testing)")
    a = ap.parse_args(argv)
    ALLOWED.update(a.allow_host)
    out = pathlib.Path(a.out); guard_out(out); out.mkdir(parents=True, exist_ok=True)
    F = JsFetcher(out, a.workers, a.delay, a.retries, a.timeout, a.per_host_limit)
    stop = threading.Event(); threading.Thread(target=F.progress_loop, args=(a.progress_interval, stop), daemon=True).start()
    files, graph, cdx_failed, archive_js_paths = [], {}, [], set()
    sweep = {"rows": 0, "js": 0, "distinctJsDownloads": 0}

    # ---------------- archive ----------------
    if not a.no_archive:
        years = parse_years(a.archive_years)
        F.phase = "cdx-sweep"; F.print_progress()
        rows, cdx_failed = cdx_sweep(F, a.arquivo_base, a.archive_hosts.split(","), years)
        js_rows = sorted((r for r in rows if is_js(r)), key=lambda r: r["timestamp"])
        groups = collections.OrderedDict()
        for r in js_rows:
            h, rel = host_path(r["url"])
            groups.setdefault((h, rel, urllib.parse.urlparse(r["url"]).query, r.get("digest")), []).append(r)
            archive_js_paths.add((h, rel))
        sweep.update(rows=len(rows), js=len(js_rows), distinctJsDownloads=len(groups))
        F.phase_start("archive-js", len(groups))
        results = list(F.pool.map(lambda g: archive_capture(F, a.arquivo_base, g), groups.values()))
        for attempts, group in results:
            files.extend(attempts)
            first = attempts[-1]
            tried = {e["archiveTimestamp"] for e in attempts}
            for r in group:  # remaining captures of identical content: no re-download, just recorded
                if r["timestamp"] in tried: continue
                ok = first["status"] == "downloaded"
                files.append({"source": "arquivo", "sourceUrl": r["url"], "archiveTimestamp": r["timestamp"],
                              "replayUrl": None, "status": "duplicate" if ok else "not-attempted", "bytes": 0,
                              "contentType": r.get("mime"), "digest": r.get("digest"), "localPath": None,
                              "sha256": first.get("sha256") if ok else None,
                              "duplicateOf": first.get("localPath") if ok else None, "discoveredFrom": "arquivo-cdx"})
        # archived index pages -> referenced scripts (pages are parsed, not saved)
        hy = set(parse_years(a.html_years)) if a.html_years else set()
        pages = collections.OrderedDict()
        for r in rows:
            if r.get("status") == "200" and "html" in r.get("mime", "") and int(r["timestamp"][:4]) in hy and urllib.parse.urlparse(r["url"]).path in ("", "/", "/index.html"):
                pages.setdefault((r["url"].split("://", 1)[-1], r.get("digest")), r)
        F.phase_start("archive-html", len(pages))
        def page_job(r):
            st, body, _ = F.get(f"{a.arquivo_base}/noFrame/replay/{r['timestamp']}id_/{r['url']}")
            F.count("downloaded" if st == 200 else "other", len(body) if st == 200 else 0)
            return r, (refs(r["url"], body.decode("utf-8", "replace")) if st == 200 else set())
        captured = collections.defaultdict(set)  # (host,path) -> years with a JS capture
        for r in js_rows:
            h, rel = host_path(r["url"]); captured[(h, rel)].add(r["timestamp"][:4])
        missing = {}
        for r, found in F.pool.map(page_job, list(pages.values())):
            for ref in found:
                if not ref.endswith((".js", ".mjs")): continue
                h, rel = host_path(ref)
                archive_js_paths.add((h, rel))
                if r["timestamp"][:4] not in captured[(h, rel)]:
                    missing.setdefault((ref, r["timestamp"][:4]), r["timestamp"])
        for (ref, year), ts in sorted(missing.items()):
            files.append({"source": "arquivo", "sourceUrl": ref, "archiveTimestamp": ts, "replayUrl": None,
                          "status": "not-archived", "bytes": 0, "contentType": None, "localPath": None, "sha256": None,
                          "duplicateOf": None, "discoveredFrom": f"archived index page {ts} (no {year} capture of this script)"})

    # ---------------- live ----------------
    if not a.no_live:
        F.phase_start("live-crawl", 0)
        st, body, ct = F.get(a.start)
        F._log(url=a.start, status=st, type=ct, bytes=len(body))
        if st == 200:
            dest = F.out / "live" / urllib.parse.urlparse(a.start).hostname / "index.html"
            dest.parent.mkdir(parents=True, exist_ok=True)
            if not dest.exists() or dest.read_bytes() == body: dest.write_bytes(body)
            files.append({"source": "live", "sourceUrl": a.start, "archiveTimestamp": None, "replayUrl": None, "status": "downloaded",
                          "bytes": len(body), "contentType": ct, "localPath": str(dest.relative_to(F.out)),
                          "sha256": hashlib.sha256(body).hexdigest(), "duplicateOf": None, "discoveredFrom": "start"})
            frontier = refs(a.start, body.decode("utf-8", "replace")); graph[a.start] = sorted(frontier)
            disc = {u: a.start for u in frontier}
        else:
            print(f"entry page failed: {st}", file=sys.stderr); frontier, disc = set(), {}
        # probe every archived script path on the live hosts too (records 200/403/404/html-fallback either way)
        for h, rel in archive_js_paths:
            for lh in LIVE_HOSTS:
                if rel: u = f"https://{lh}/{rel}"; frontier.add(u); disc.setdefault(u, "archive-path-probe")
        seen, nlive = set(), 0
        while frontier and nlive < a.max_files:
            batch = sorted(u for u in frontier if u not in seen); seen.update(batch); frontier = set()
            F.total += len(batch)
            for u, rec, data in F.pool.map(lambda u: live_job(F, u), batch):
                files.append(live_entry(u, rec, disc.get(u)))
                if rec["status"] != 200: continue
                nlive += 1
                kids = refs(u, data.decode("utf-8", "replace")) if u.endswith((".js", ".mjs")) else set()
                graph[u] = sorted(kids)
                for k in kids:
                    disc.setdefault(k, u)
                    if k not in seen: frontier.add(k)

    # ---------------- post-processing: content duplicates, verification, manifest ----------------
    by_sha = {}
    for e in files:
        if e.get("localPath") and e["status"] == "downloaded":
            first = by_sha.setdefault(e["sha256"], e["localPath"])
            if first != e["localPath"]: e["duplicateOf"] = first  # identical bytes under another path/timestamp (file kept)
    if a.verify_original:  # read-only: compare only the exact capture timestamp the untouched snapshot was taken from
        orig = {m["path"]: (m["sha256"], m["ts"]) for m in json.loads(pathlib.Path(a.verify_original).read_text()) if "sha256" in m}
        for e in files:
            if e["source"] != "arquivo" or not e.get("sha256"): continue
            rel = host_path(e["sourceUrl"])[1]
            if rel in orig and e["archiveTimestamp"] == orig[rel][1]:
                e["matchesUntouchedOriginal"] = orig[rel][0] == e["sha256"]  # for `duplicate` rows the sha comes from the identical-digest capture
    stop.set(); F.print_progress()
    count = collections.Counter((e["source"], e["status"]) for e in files)
    summary = {"generatedAt": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"), "workers": a.workers,
               "cdx": sweep, "cdxWindowsFailed": cdx_failed, "requests": F.stats["requests"], "retries": F.stats["retries"],
               "counts": {f"{s}:{st}": n for (s, st), n in sorted(count.items())},
               "bytesDownloaded": sum(e["bytes"] for e in files if e["status"] == "downloaded")}
    files.sort(key=lambda e: (e["source"], e["sourceUrl"], e.get("archiveTimestamp") or ""))
    (out / "MANIFEST.json").write_text(json.dumps({"summary": summary, "files": files}, indent=1))
    (out / "GRAPH.json").write_text(json.dumps(graph, indent=1))
    print(json.dumps(summary["counts"], indent=1)); print(f"manifest: {out/'MANIFEST.json'}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
