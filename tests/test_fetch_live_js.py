"""Offline tests for asset-fetcher/fetch_live_js.py against a local fake of Arquivo.pt (no internet)."""
import hashlib, http.server, importlib.util, json, pathlib, tempfile, threading, time, unittest, urllib.parse

ROOT = pathlib.Path(__file__).parent.parent
spec = importlib.util.spec_from_file_location("flj", ROOT / "asset-fetcher/fetch_live_js.py")
flj = importlib.util.module_from_spec(spec); spec.loader.exec_module(flj)

JQ = b"/* jquery */ window.$=1;"
CLIENT18 = b"(function(){/*client 2018*/})();"
FLAKY = b"/* flaky but fine */"
HTML = b"<html><script src='jquery.js'></script><script>var s=document.createElement('script');s.src='missing.js?x='+(+new Date());</script></html>"
CONTENT = {"jquery.js": JQ, "client.js": CLIENT18, "flaky.js": FLAKY, "errpage.js": b"<!DOCTYPE html><html>error</html>", "page": HTML}
st = {"hits": {}, "inflight": 0, "maxinflight": 0, "lock": threading.Lock()}

def table():
    t = [("20200101000000", "https://mope.io/jquery.js", "application/javascript", "dJQ"),
         ("20200601000000", "https://mope.io/jquery.js", "application/javascript", "dJQ"),      # same digest -> duplicate
         ("20180421014457", "http://mope.io/client.js", "application/javascript", "dC18"),
         ("20200301000000", "https://mope.io/flaky.js", "application/javascript", "dFL"),
         ("20200302000000", "https://mope.io/errpage.js", "application/javascript", "dER")]
    t += [(f"2020{m:02d}{d:02d}120000", "https://mope.io/", "text/html", "dPAGE") for m in range(1, 13) for d in range(1, 29)]  # 336 pages
    # filler so a whole-year window exceeds the 999-row cap and must be split
    t += [(f"2020{m:02d}{d:02d}{h:02d}0000", f"https://mope.io/pad/{m}{d}{h}.png", "image/png", f"p{m}{d}{h}") for m in range(1, 13) for d in range(1, 29) for h in range(2)]
    return sorted(t)

class H(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def send(self, code, body, ct="text/plain"):
        self.send_response(code); self.send_header("Content-Type", ct); self.send_header("Content-Length", str(len(body))); self.end_headers(); self.wfile.write(body)
    def do_GET(self):
        u = urllib.parse.urlparse(self.path); q = urllib.parse.parse_qs(u.query)
        if u.path == "/wayback/cdx":
            lo, hi = q["from"][0], q["to"][0]
            rows = [{"timestamp": ts, "url": url, "mime": mime, "status": "200", "digest": dg} for ts, url, mime, dg in table() if lo <= ts <= hi]
            st["hits"]["cdx"] = st["hits"].get("cdx", 0) + 1
            return self.send(200, "\n".join(json.dumps(r) for r in rows[:999]).encode(), "text/plain")  # real server caps ~999
        if u.path.startswith("/noFrame/replay/"):
            rest = u.path[len("/noFrame/replay/"):]; ts, _, url = rest.partition("id_/")
            name = "page" if url.rstrip("/").endswith("mope.io") else url.rsplit("/", 1)[-1]
            with st["lock"]:
                st["hits"][name] = st["hits"].get(name, 0) + 1; n = st["hits"][name]
                st["inflight"] += 1; st["maxinflight"] = max(st["maxinflight"], st["inflight"])
            try:
                time.sleep(0.05)
                if name == "flaky.js" and n < 3: return self.send(503, b"busy")
                if name in CONTENT: return self.send(200, CONTENT[name], "text/html" if name in ("page", "errpage.js") else "application/javascript")
                return self.send(404, b"nope")
            finally:
                with st["lock"]: st["inflight"] -= 1
        self.send(404, b"nope")

class T(unittest.TestCase):
    @classmethod
    def setUpClass(c):
        c.srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), H); threading.Thread(target=c.srv.serve_forever, daemon=True).start()
        c.base = f"http://127.0.0.1:{c.srv.server_address[1]}"
    @classmethod
    def tearDownClass(c): c.srv.shutdown(); c.srv.server_close()

    def run_main(self, *extra):
        d = tempfile.TemporaryDirectory(); self.addCleanup(d.cleanup); out = pathlib.Path(d.name) / "out"
        st["hits"].clear(); st["maxinflight"] = 0
        flj.main(["--out", str(out), "--no-live", "--arquivo-base", self.base, "--archive-hosts", "mope.io", "--archive-years", "2018-2020",
                  "--html-years", "2020", "--retries", "3", "--progress-interval", "60", *extra])
        m = json.loads((out / "MANIFEST.json").read_text()); return out, m

    def test_cdx_cap_is_split_and_nothing_lost(self):
        out, m = self.run_main()
        self.assertEqual(m["summary"]["cdx"]["rows"], len(table()))          # all 1000+ rows recovered despite the 999 cap
        self.assertGreater(st["hits"]["cdx"], 3)                              # windows really were split

    def test_archive_saved_separately_with_original_structure_and_timestamp(self):
        out, m = self.run_main()
        self.assertEqual((out / "archive/20180421014457/mope.io/client.js").read_bytes(), CLIENT18)
        self.assertEqual((out / "archive/20200101000000/mope.io/jquery.js").read_bytes(), JQ)
        self.assertFalse((out / "live").exists())

    def test_duplicates_not_redownloaded_and_recorded(self):
        out, m = self.run_main()
        jq = [e for e in m["files"] if e["sourceUrl"].endswith("jquery.js")]
        self.assertEqual(sorted(e["status"] for e in jq), ["downloaded", "duplicate"])
        dup = next(e for e in jq if e["status"] == "duplicate")
        self.assertEqual(dup["duplicateOf"], "archive/20200101000000/mope.io/jquery.js"); self.assertIsNone(dup["localPath"])
        self.assertEqual(st["hits"]["jquery.js"], 1)

    def test_503_retried_and_error_page_rejected(self):
        out, m = self.run_main()
        fl = next(e for e in m["files"] if e["sourceUrl"].endswith("flaky.js")); self.assertEqual(fl["status"], "downloaded"); self.assertEqual(st["hits"]["flaky.js"], 3)
        er = next(e for e in m["files"] if e["sourceUrl"].endswith("errpage.js"))
        self.assertEqual(er["status"], "archive-error-page"); self.assertIsNone(er["localPath"])
        self.assertFalse((out / "archive/20200302000000/mope.io/errpage.js").exists())

    def test_referenced_but_never_archived_script_is_listed(self):
        out, m = self.run_main()
        na = [e for e in m["files"] if e["status"] == "not-archived"]
        self.assertEqual([e["sourceUrl"] for e in na], ["https://mope.io/missing.js"])   # from the dynamic `script.src=` loader
        self.assertTrue(na[0]["archiveTimestamp"].startswith("2020"))

    def test_manifest_fields_and_sha(self):
        out, m = self.run_main()
        e = next(e for e in m["files"] if e["status"] == "downloaded" and e["sourceUrl"].endswith("client.js"))
        for k in ("source", "sourceUrl", "archiveTimestamp", "localPath", "status", "bytes", "sha256", "replayUrl"): self.assertIn(k, e)
        self.assertEqual(e["sha256"], hashlib.sha256(CLIENT18).hexdigest()); self.assertEqual(e["source"], "arquivo")

    def test_never_overwrites_existing_file(self):
        d = tempfile.TemporaryDirectory(); self.addCleanup(d.cleanup); out = pathlib.Path(d.name) / "out"
        pre = out / "archive/20180421014457/mope.io/client.js"; pre.parent.mkdir(parents=True); pre.write_bytes(b"PRECIOUS")
        flj.main(["--out", str(out), "--no-live", "--arquivo-base", self.base, "--archive-hosts", "mope.io", "--archive-years", "2018", "--html-years", "", "--progress-interval", "60"])
        self.assertEqual(pre.read_bytes(), b"PRECIOUS")

    def test_refuses_output_inside_original(self):
        with self.assertRaises(SystemExit):
            flj.main(["--out", str(ROOT / "original/untouched-2020-snapshot/x"), "--no-live", "--no-archive"])
        with self.assertRaises(SystemExit):
            flj.main(["--out", str(ROOT / "original"), "--no-live", "--no-archive"])
        self.assertFalse((ROOT / "original/untouched-2020-snapshot/x").exists())

    def test_retries_are_logged_and_counted(self):
        out, m = self.run_main()
        self.assertEqual(m["summary"]["retries"], 2)      # flaky.js failed twice before succeeding
        evs = [json.loads(l) for l in (out / "fetch.log").read_text().splitlines()]
        self.assertEqual(sum(1 for e in evs if e.get("event") == "retry"), 2)

    def test_75_workers_run_concurrently(self):
        out, m = self.run_main("--workers", "75")
        self.assertGreater(st["maxinflight"], 2); self.assertLessEqual(st["maxinflight"], 75)

    def test_verify_against_untouched_original(self):
        d = tempfile.TemporaryDirectory(); self.addCleanup(d.cleanup); mf = pathlib.Path(d.name) / "MANIFEST.json"
        mf.write_text(json.dumps([{"path": "jquery.js", "sha256": hashlib.sha256(JQ).hexdigest(), "ts": "20200601000000"},   # the *duplicate* capture
                                  {"path": "client.js", "sha256": "0" * 64, "ts": "20180421014457"}]))
        out, m = self.run_main("--verify-original", str(mf))
        jq = {e["archiveTimestamp"]: e.get("matchesUntouchedOriginal") for e in m["files"] if e["sourceUrl"].endswith("jquery.js")}
        self.assertIsNone(jq["20200101000000"])           # other timestamps are not judged against the snapshot
        self.assertIs(jq["20200601000000"], True)         # duplicate row verified via its identical-digest twin
        cl = next(e for e in m["files"] if e["sourceUrl"].endswith("client.js")); self.assertIs(cl["matchesUntouchedOriginal"], False)

    def test_reference_discovery_covers_dynamic_loaders(self):
        r = flj.refs("https://mope.io/", HTML.decode()); self.assertEqual(sorted(x.rsplit("/", 1)[-1] for x in r), ["jquery.js", "missing.js"])
        self.assertEqual(flj.refs("https://mope.io/sw.js", 'importScripts("a.js","b.js")'), {"https://mope.io/a.js"})
        self.assertEqual(flj.refs("https://mope.io/c/x.js", 'import("./y.js");import z from"../k.js"'), {"https://mope.io/c/y.js", "https://mope.io/k.js"})
        self.assertEqual(flj.refs("https://evil.example/", '<script src="https://evil.example/a.js">'), set())   # off-host refs ignored

if __name__ == "__main__": unittest.main()
