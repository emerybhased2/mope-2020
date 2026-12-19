"""Server-region extraction: facts about the archived client, and the honest negative about the 2020 snapshot."""
import hashlib, json, pathlib, re, subprocess, sys
ROOT = pathlib.Path(__file__).resolve().parents[1]; DATA = ROOT / "shared/data/server-regions.json"

def test_regions_and_servers():
    d = json.loads(DATA.read_text())
    assert [(r["id"], r["servers"]) for r in d["regions"]] == [("USA-East", 12), ("USA-West", 6), ("Brazil/ USA-South", 5), ("Europe", 23), ("Asia/Australia", 3)]
    assert len(d["servers"]) == 49 and len({s["name"] for s in d["servers"]}) == 49 and len({s["ip"] for s in d["servers"]}) == 49
    assert all(re.fullmatch(r"\d{1,3}(\.\d{1,3}){3}", s["ip"]) for s in d["servers"])
    assert d["connection"]["wsPort"] == 7020 and d["connection"]["wssPort"] == 7021

def test_source_hash_matches_archived_file():
    d = json.loads(DATA.read_text()); assert hashlib.sha256((ROOT / d["source"]["file"]).read_bytes()).hexdigest() == d["source"]["sha256"]

def test_extraction_is_deterministic(tmp_path):
    before = DATA.read_text(); subprocess.run([sys.executable, "-I", str(ROOT / "shared/tools/extract_server_regions.py")], check=True, capture_output=True); assert DATA.read_text() == before

def test_2020_snapshot_has_no_server_list():
    """The 2020 index.html/assets contain no IPs or region names: the list lived in the (unarchived) 2020 client.js."""
    snap = ROOT / "original/untouched-2020-snapshot"; ip = re.compile(rb"\b\d{2,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b"); hits = []
    for p in snap.rglob("*"):
        if p.is_file() and p.suffix in (".html", ".js", ".css", ".json") and p.name != "MANIFEST.json":
            b = p.read_bytes(); hits += [(p.name, m.group(0)) for m in ip.finditer(b) if not m.group(0).startswith((b"127.", b"0.", b"1.", b"2.", b"3.", b"4."))]
            assert b"USA-East" not in b, p
    assert not [h for h in hits if h[1] in {s["ip"].encode() for s in json.loads(DATA.read_text())["servers"]}], hits
