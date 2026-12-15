#!/usr/bin/env python3
"""Star papers on the paper digest (https://robinschmid.xyz/papers/) from this machine.

    python3 scripts/star.py 2612.03747 2611.01234   star these (an arXiv ID or link each)
    python3 scripts/star.py --remove 2612.03747      take the star away
    python3 scripts/star.py --list                   show what is starred
    add --dry-run to see the change without saving it

The change is committed to site/data/papers/starred.json on GitHub's main branch through the API,
so this checkout doesn't need to be clean or up to date. The commit redeploys the site (about a
minute) and the next daily run folds it into the single commit. Each starred paper is copied from
the digest as it is on GitHub; a paper that isn't in the digest is fetched from arXiv.

GitHub access: GITHUB_TOKEN from the environment or from .env in the repository root (never
committed), otherwise the GitHub CLI's login (`gh auth login`).
"""
from __future__ import annotations

import argparse
import base64
import json
import os
import re
import subprocess
import sys
import urllib.error
import urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path

from common import http_get, load_config, today

REPO = "robin271828/robinschmid.xyz"
DATA = "site/data/papers/"
STAR_FILE = DATA + "starred.json"
ROOT = Path(__file__).resolve().parent.parent
ID_RX = re.compile(r"(\d{4}\.\d{4,5})(?:v\d+)?")


def github_token() -> str:
    if tok := os.environ.get("GITHUB_TOKEN", "").strip():
        return tok
    env = ROOT / ".env"
    if env.exists():
        for line in env.read_text().splitlines():
            key, _, val = line.partition("=")
            if key.strip().removeprefix("export ").strip() == "GITHUB_TOKEN" and val.strip():
                return val.strip().strip("\"'")
    try:
        return subprocess.run(["gh", "auth", "token"], capture_output=True, text=True, check=True).stdout.strip()
    except (OSError, subprocess.CalledProcessError):
        sys.exit("No GitHub access: put GITHUB_TOKEN=... in .env, or log in with `gh auth login`.")


class GitHub:
    def __init__(self, token: str) -> None:
        self.token = token

    def call(self, path: str, method: str = "GET", body: dict | None = None, raw: bool = False):
        headers = {"Accept": "application/vnd.github.raw" if raw else "application/vnd.github+json",
                   "Authorization": f"Bearer {self.token}", "X-GitHub-Api-Version": "2022-11-28"}
        data = None
        if body is not None:
            data = json.dumps(body).encode()
            headers["Content-Type"] = "application/json"
        req = urllib.request.Request(f"https://api.github.com{path}", data=data, method=method, headers=headers)
        with urllib.request.urlopen(req, timeout=60) as r:
            return json.loads(r.read())

    def read_json(self, path: str) -> dict:
        return self.call(f"/repos/{REPO}/contents/{path}?ref=main", raw=True)


def find_in_digest(gh: GitHub, ids: set[str]) -> dict[str, dict]:
    """The digest's own copy of each paper, from the daily months and the venue lists."""
    found: dict[str, dict] = {}
    index = gh.read_json(DATA + "index.json")
    sources = [DATA + f"{m}.json" for m in sorted(index.get("months", []), reverse=True)] + [DATA + "venues.json"]
    for path in sources:
        d = gh.read_json(path)
        papers = d.get("entries") or [p for v in d.get("venues", []) for p in v.get("papers", [])]
        for p in papers:
            if p["id"] in ids and p["id"] not in found:
                found[p["id"]] = p
        if len(found) == len(ids):
            break
    return found


def from_arxiv(aid: str) -> dict | None:
    """Build a digest card for a paper the digest never picked, the way fetch_papers.py does."""
    import fetch_papers as fp

    root = ET.fromstring(http_get(fp.API, {"id_list": aid}))
    e = root.find("a:entry", fp.NS)
    if e is None or "/abs/" not in e.findtext("a:id", "", fp.NS):
        return None
    p = fp.parse_entry(e)
    cfg = load_config()
    kw, tags = fp.keyword_score(p, fp.compile_topics(cfg))
    entry = fp.finalize(p, kw, tags, None, fp.detect_venue(p, fp.venue_matchers(cfg)))
    if fig := fp.find_figure(aid)[0]:
        entry["fig"] = fig
    return entry


def main() -> int:
    ap = argparse.ArgumentParser(description="Star papers on robinschmid.xyz/papers.")
    ap.add_argument("ids", nargs="*", help="arXiv IDs or links")
    ap.add_argument("-r", "--remove", action="store_true", help="remove the stars instead")
    ap.add_argument("-l", "--list", action="store_true", help="list the starred papers")
    ap.add_argument("-n", "--dry-run", action="store_true", help="show the change, don't save it")
    args = ap.parse_args()

    gh = GitHub(github_token())
    if args.list or not args.ids:
        starred = gh.read_json(STAR_FILE).get("papers", [])
        for p in starred:
            print(f"{p.get('starred', ''):10}  {p['id']:11}  {p['title']}")
        if not starred:
            print("No starred papers yet.")
        return 0

    ids = []
    for raw in args.ids:
        m = ID_RX.search(raw)
        if not m:
            sys.exit(f"Not an arXiv ID: {raw}")
        ids.append(m.group(1))

    fetched: dict[str, dict | None] = {}   # kept if the save has to start over
    for attempt in range(3):
        f = gh.call(f"/repos/{REPO}/contents/{STAR_FILE}?ref=main")
        papers = json.loads(base64.b64decode(f["content"])).get("papers", [])
        have = {p["id"] for p in papers}
        titles = {p["id"]: p["title"] for p in papers}
        changed = []
        if args.remove:
            for aid in ids:
                if aid in have:
                    changed.append(aid)
                else:
                    print(f"{aid}: not starred")
            papers = [p for p in papers if p["id"] not in changed]
        else:
            new = [aid for aid in ids if aid not in have]
            for aid in ids:
                if aid in have:
                    print(f"{aid}: already starred")
            missing = {aid for aid in new if aid not in fetched}
            if missing:
                fetched.update(find_in_digest(gh, missing))
            for aid in new:
                if aid not in fetched:
                    print(f"{aid}: not in the digest, fetching it from arXiv")
                    fetched[aid] = from_arxiv(aid)
                p = fetched[aid]
                if p is None:
                    print(f"{aid}: arXiv doesn't know this paper, skipped")
                    continue
                p = {k: v for k, v in p.items() if k != "fig_tries"}
                p["starred"] = today().isoformat()
                papers.insert(0, p)
                titles[aid] = p["title"]
                changed.append(aid)
        if not changed:
            return 0
        verb = "unstar" if args.remove else "star"
        for aid in changed:
            print(f"{verb} {aid}  {titles[aid]}")
        if args.dry_run:
            print("dry run: nothing saved")
            return 0
        user = gh.call("/user")   # commit as this GitHub account with its no-reply address
        who = {"name": user.get("name") or user["login"], "email": f"{user['id']}+{user['login']}@users.noreply.github.com"}
        content = json.dumps({"papers": papers}, indent=1, ensure_ascii=False) + "\n"
        try:
            gh.call(f"/repos/{REPO}/contents/{STAR_FILE}", "PUT", {
                "message": f"papers: {verb} {', '.join(changed)}", "branch": "main", "sha": f["sha"],
                "content": base64.b64encode(content.encode()).decode(), "author": who, "committer": who})
        except urllib.error.HTTPError as e:
            if e.code in (409, 422) and attempt < 2:   # changed meanwhile (the daily run): read it again
                continue
            raise
        print("Saved. Live at https://robinschmid.xyz/papers/?view=starred in about a minute.")
        return 0
    return 1


if __name__ == "__main__":
    sys.exit(main())
