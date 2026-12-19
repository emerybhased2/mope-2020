"""Offline policy tests for asset-fetcher/fetch_assets.py (local HTTP server, no internet)."""
import http.server, importlib.util, pathlib, tempfile, threading, unittest

spec = importlib.util.spec_from_file_location("fa", pathlib.Path(__file__).parent.parent / "asset-fetcher/fetch_assets.py")
fa = importlib.util.module_from_spec(spec); spec.loader.exec_module(fa)
HITS = {}

class H(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_GET(self):
        HITS[self.path] = HITS.get(self.path, 0) + 1
        n = HITS[self.path]
        if self.path == "/ok.png": code, ct, body = 200, "image/png", b"\x89PNG"
        elif self.path == "/private.png": code, ct, body = 403, "application/xml", b"<Error/>"
        elif self.path == "/flaky.png": code, ct, body = (503 if n < 3 else 200), "image/png", b"x"
        elif self.path == "/spa.png": code, ct, body = 200, "text/html", b"<html>app</html>"
        elif self.path == "/a/b/c.json": code, ct, body = 200, "application/json", b"{}"
        else: code, ct, body = 404, "text/plain", b"no"
        self.send_response(code); self.send_header("Content-Type", ct); self.send_header("Content-Length", str(len(body))); self.end_headers(); self.wfile.write(body)

class T(unittest.TestCase):
    @classmethod
    def setUpClass(c):
        c.srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), H); threading.Thread(target=c.srv.serve_forever, daemon=True).start()
        c.base = f"http://127.0.0.1:{c.srv.server_address[1]}"
    @classmethod
    def tearDownClass(c): c.srv.shutdown()
    def setUp(self):
        self.d = tempfile.TemporaryDirectory(); self.out = pathlib.Path(self.d.name)
        self.f = fa.Fetcher(self.out, 2, 0, 3, 5); HITS.clear()
    def test_saves_with_original_path(self):
        rec, _ = self.f.fetch(self.base, "a/b/c.json")
        self.assertEqual(rec["status"], 200); self.assertTrue((self.out / f"127.0.0.1:{self.srv.server_address[1]}" / "a/b/c.json").exists())
    def test_403_not_retried_and_not_saved(self):
        rec, _ = self.f.fetch(self.base, "private.png")
        self.assertEqual(rec["status"], 403); self.assertEqual(HITS["/private.png"], 1)
    def test_404_not_retried(self):
        self.f.fetch(self.base, "nope.png"); self.assertEqual(HITS["/nope.png"], 1)
    def test_5xx_retried_then_succeeds(self):
        rec, _ = self.f.fetch(self.base, "flaky.png"); self.assertEqual(rec["status"], 200); self.assertEqual(HITS["/flaky.png"], 3)
    def test_html_fallback_rejected(self):
        rec, _ = self.f.fetch(self.base, "spa.png"); self.assertEqual(rec["status"], "html-fallback"); self.assertNotIn("sha256", rec)

    def test_dotdot_cannot_escape_output_dir(self):
        self.assertEqual(fa.norm("../../etc/passwd"), "etc/passwd")
        self.assertEqual(fa.norm("https://mope.io/../assets/x.svg"), "assets/x.svg")
        self.f.fetch(self.base, "../../ok.png")
        self.assertEqual([p for p in self.out.parent.glob("ok.png")], [])

if __name__ == "__main__": unittest.main()
