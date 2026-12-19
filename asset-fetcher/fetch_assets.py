#!/usr/bin/env python3
"""Task 3 — fetch publicly accessible mope.io assets, preserving original paths.

Policy (deliberate):
  * Only plain unauthenticated GETs of candidate URLs. No bucket-listing tricks,
    no signed-URL guessing, no header spoofing, no retry of 401/403 (access denied
    is recorded and respected). 404/410 are not retried either.
  * s3.mope.io is S3-style: 403 can mean "private" or "does not exist", so it is
    only probed for candidate paths we already know from other evidence.
  * Retries (with exponential backoff) apply only to network errors, 429 and 5xx.
  * HTML answers for non-HTML paths are rejected (the live SPA returns index.html
    for unknown files).

Candidate sources: --seed files (one path/URL per line), the CDX evidence JSON,
and a crawl of the live page that scans HTML/CSS/JS for asset-like paths.

Output: <out>/<host>/<original/path>, plus fetch.log (JSONL) and MANIFEST.json.
"""
import argparse, concurrent.futures as cf, hashlib, json, mimetypes, pathlib, re, sys, threading, time
import urllib.error, urllib.parse, urllib.request

UA = "mopeio-2020-asset-fetcher/1.0 (historical archive project; polite, rate-limited)"
HOSTS = ["https://mope.io", "https://s3.mope.io"]
ASSET_EXT = r"png|jpe?g|gif|webp|svg|ico|mp3|ogg|wav|m4a|json|css|js|txt|woff2?|ttf|atlas|mp4|webm"
PATH_RE = re.compile(r"[A-Za-z0-9_./~%+@-]*[A-Za-z0-9_-]\.(?:EXT)(?![A-Za-z0-9])".replace("EXT", ASSET_EXT))
HTML_EXT = {".html", ".htm"}


class Fetcher:
    def __init__(self, out, workers, delay, retries, timeout):
        self.out, self.retries, self.timeout = pathlib.Path(out).resolve(), retries, timeout
        self.delay, self.lock, self.last = delay, threading.Lock(), 0.0
        self.results = {}
        self.log = open(self.out / "fetch.log", "w", buffering=1)
        self.pool = cf.ThreadPoolExecutor(workers)

    def _throttle(self):
        with self.lock:  # global politeness: at most one request start per `delay` seconds
            wait = self.last + self.delay - time.time()
            if wait > 0: time.sleep(wait)
            self.last = time.time()

    def _log(self, **kw):
        kw["t"] = time.strftime("%Y-%m-%dT%H:%M:%S")
        with self.lock: self.log.write(json.dumps(kw) + "\n")

    def on_retry(self, url, attempt, reason):
        self._log(event="retry", url=url, attempt=attempt + 1, reason=reason)

    def get(self, url):
        """Returns (status, body, content_type). Never raises."""
        for attempt in range(self.retries + 1):
            self._throttle()
            try:
                req = urllib.request.Request(url, headers={"User-Agent": UA})
                with urllib.request.urlopen(req, timeout=self.timeout) as r:
                    return r.status, r.read(), r.headers.get("Content-Type", "")
            except urllib.error.HTTPError as e:
                if e.code == 429 or e.code >= 500:
                    self.on_retry(url, attempt, e.code)
                    ra = e.headers.get("Retry-After", "")
                    time.sleep(int(ra) if ra.isdigit() else 2 ** attempt * 2)
                    last = (e.code, b"", "")
                    continue
                return e.code, b"", e.headers.get("Content-Type", "")  # 403/404: respect, no retry
            except Exception as e:  # network error
                self.on_retry(url, attempt, "network-error")
                last = (0, str(e).encode(), "")
                time.sleep(2 ** attempt)
        return last

    def fetch(self, base, path, subdir=""):
        """subdir: optional folder under --out (e.g. "live") so live/archive output never mix."""
        url = f"{base}/{path.lstrip('/')}"
        ext = pathlib.PurePosixPath(urllib.parse.urlparse(path).path).suffix.lower()
        st, body, ct = self.get(url)
        ok = st == 200 and len(body) > 0
        if ok and "text/html" in ct.lower() and ext not in HTML_EXT:
            ok, st = False, "html-fallback"  # SPA catch-all, not a real file
        rec = {"url": url, "status": st, "type": ct, "bytes": len(body) if ok else 0}
        if ok:
            rel = urllib.parse.urlparse(path).path.lstrip("/") or "index.html"
            dest = (self.out / subdir / urllib.parse.urlparse(base).netloc / norm(rel)).resolve() if norm(rel) else None
            if dest is None or self.out.resolve() not in dest.parents:
                rec["status"], rec["bytes"] = "unsafe-path", 0
                self._log(**rec); return rec, b""
            rec["sha256"] = hashlib.sha256(body).hexdigest()
            if dest.exists() and hashlib.sha256(dest.read_bytes()).hexdigest() != rec["sha256"]:
                rec["status"], rec["bytes"] = "conflict", 0  # never overwrite a different existing file
                self._log(**{k: v for k, v in rec.items() if k != "path"}); return rec, b""
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes(body)
            rec["path"] = str(dest.relative_to(self.out))
        self._log(**{k: v for k, v in rec.items() if k != "path"})
        return rec, (body if ok else b"")


def norm(p):
    p = p.strip().split("#")[0]
    if not p: return None
    p = urllib.parse.urlparse(p)
    path = (p.path or "").lstrip("/")
    # collapse "." / ".." / empty segments: CSS in /c/ refers to "../assets/x" meaning /assets/x,
    # and this also makes path traversal out of the output directory impossible.
    path = "/".join(seg for seg in path.split("/") if seg not in ("", ".", ".."))
    return path or None  # query strings (cache-busters) are dropped; the path is the identity


def seeds_from_cdx(f):
    rows = json.loads(pathlib.Path(f).read_text())
    return {norm(r["url"]) for r in rows if r.get("status") == "200" and "mope.io" in r["url"]
            and not r["url"].rstrip("/").endswith("mope.io") and "robots" not in r["url"]}


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--out", required=True)
    ap.add_argument("--seed", action="append", default=[], help="file of paths/URLs, one per line")
    ap.add_argument("--cdx", action="append", default=[], help="CDX evidence JSON (paths only are used)")
    ap.add_argument("--no-crawl", action="store_true")
    ap.add_argument("--hosts", nargs="+", default=HOSTS)
    ap.add_argument("--workers", type=int, default=4)
    ap.add_argument("--delay", type=float, default=0.25, help="min seconds between request starts")
    ap.add_argument("--retries", type=int, default=3)
    ap.add_argument("--timeout", type=int, default=30)
    ap.add_argument("--max-crawl", type=int, default=400, help="cap on crawled files")
    a = ap.parse_args()
    out = pathlib.Path(a.out); out.mkdir(parents=True, exist_ok=True)
    F = Fetcher(out, a.workers, a.delay, a.retries, a.timeout)

    cand = set()
    for f in a.seed:
        cand |= {norm(l) for l in pathlib.Path(f).read_text().splitlines() if l.strip() and not l.startswith("#")}
    for f in a.cdx: cand |= seeds_from_cdx(f)
    cand.discard(None)

    manifest, seen = {}, set()

    def run(batch):
        jobs = [(h, p) for p in sorted(batch) for h in a.hosts if (h, p) not in seen]
        seen.update(jobs)
        got = []
        for rec, body in F.pool.map(lambda j: F.fetch(*j), jobs):
            if rec["status"] == 200:
                manifest[rec["url"]] = rec; got.append((rec, body))
        return got

    # 1. crawl live entry points (HTML/CSS/JS), discovering more candidate paths
    crawled = 0
    if not a.no_crawl:
        queue = {"", "index.html"}
        while queue and crawled < a.max_crawl:
            got = run(queue); queue = set()
            for rec, body in got:
                crawled += 1
                ext = pathlib.PurePosixPath(urllib.parse.urlparse(rec["url"]).path).suffix.lower()
                if ext in (".html", ".htm", ".css", ".js", ""):
                    txt = body.decode("utf-8", "replace")
                    for m in PATH_RE.findall(txt):
                        if m.startswith(("http://", "https://")) and "mope.io" not in m: continue
                        n = norm(m.replace("https://mope.io/", "").replace("https://s3.mope.io/", ""))
                        if n and (a.hosts[0], n) not in seen and len(n) < 200 and not n.startswith("//"):
                            queue.add(n)
            queue = {q for q in queue if all((h, q) not in seen for h in a.hosts)}
    # 2. seeds (known historical paths) on every host
    run(cand)

    (out / "MANIFEST.json").write_text(json.dumps(sorted(manifest.values(), key=lambda r: r["url"]), indent=1))
    log = [json.loads(l) for l in open(out / "fetch.log")]
    from collections import Counter
    print("fetched:", len(manifest), "| statuses:", dict(Counter(str(r["status"]) for r in log)))


if __name__ == "__main__":
    sys.exit(main())
