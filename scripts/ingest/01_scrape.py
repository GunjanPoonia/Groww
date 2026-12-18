"""Scrape only the explicitly configured source pages.

Phase 2: Scraping documents
- Reads URLs from config/sources.json
- Fetches ONLY those URLs (no crawling, no internal link following)
- Saves raw HTML and a manifest for traceability

Outputs:
- data/raw/<doc_id>.html
- data/raw/manifest.json
"""
from __future__ import annotations

import json
import time
from html.parser import HTMLParser
from pathlib import Path
from typing import Any
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

from utils import ensure_dir, read_json, utc_now_iso, write_json


ROOT = Path(__file__).resolve().parents[2]
CONFIG_PATH = ROOT / "config" / "sources.json"
RAW_DIR = ROOT / "data" / "raw"
MANIFEST_PATH = RAW_DIR / "manifest.json"

USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) "
    "Chrome/122.0.0.0 Safari/537.36"
)
TIMEOUT_SECONDS = 20
MAX_RETRIES = 3
RETRY_DELAY_SECONDS = 2


class TitleParser(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self._in_title = False
        self.title_parts: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag.lower() == "title":
            self._in_title = True

    def handle_endtag(self, tag: str) -> None:
        if tag.lower() == "title":
            self._in_title = False

    def handle_data(self, data: str) -> None:
        if self._in_title:
            self.title_parts.append(data)

    def get_title(self) -> str:
        return " ".join(" ".join(self.title_parts).split()).strip()


def extract_title(html_text: str) -> str:
    parser = TitleParser()
    try:
        parser.feed(html_text)
    except Exception:
        return ""
    return parser.get_title()


def fetch_html(url: str) -> tuple[int | None, str, str | None]:
    """Return (status_code, html_text, error). Only fetches the given URL."""
    last_error: str | None = None
    for attempt in range(1, MAX_RETRIES + 1):
        try:
            req = Request(url, headers={"User-Agent": USER_AGENT, "Accept": "text/html,*/*"})
            with urlopen(req, timeout=TIMEOUT_SECONDS) as resp:  # nosec - configured official URLs only
                status = getattr(resp, "status", None) or resp.getcode()
                raw = resp.read()
                charset = resp.headers.get_content_charset() or "utf-8"
                html_text = raw.decode(charset, errors="replace")
                return int(status), html_text, None
        except HTTPError as e:
            # HTTPError may still contain body; capture status and stop retrying for 4xx.
            status = int(e.code)
            body = e.read().decode("utf-8", errors="replace") if hasattr(e, "read") else ""
            if 400 <= status < 500:
                return status, body, f"HTTPError {status}: {e.reason}"
            last_error = f"HTTPError {status}: {e.reason}"
        except URLError as e:
            last_error = f"URLError: {e.reason}"
        except Exception as e:
            last_error = f"{type(e).__name__}: {e}"

        if attempt < MAX_RETRIES:
            time.sleep(RETRY_DELAY_SECONDS * attempt)

    return None, "", last_error


def validate_source(source: dict[str, Any]) -> None:
    required = ["id", "url"]
    for key in required:
        if not source.get(key):
            raise ValueError(f"Source missing required field '{key}': {source}")
    url = str(source["url"]).strip()
    if not (url.startswith("https://") or url.startswith("http://")):
        raise ValueError(f"Unsupported URL scheme for source {source.get('id')}: {url}")


def scrape_sources() -> dict[str, Any]:
    sources = read_json(CONFIG_PATH)
    if not isinstance(sources, list):
        raise ValueError("config/sources.json must be a JSON array")

    ensure_dir(RAW_DIR)

    manifest_entries: list[dict[str, Any]] = []
    success_count = 0

    for source in sources:
        if not isinstance(source, dict):
            raise ValueError(f"Invalid source entry (expected object): {source}")
        if not source.get("enabled", True):
            continue

        validate_source(source)
        doc_id = str(source["id"]).strip()
        url = str(source["url"]).strip()
        configured_title = str(source.get("title", "")).strip()

        # IMPORTANT: fetch only this configured URL. Do not crawl or follow any links.
        status_code, html_text, error = fetch_html(url)

        html_path = RAW_DIR / f"{doc_id}.html"
        html_path.write_text(html_text, encoding="utf-8", errors="replace")

        extracted_title = extract_title(html_text) if html_text else ""
        entry: dict[str, Any] = {
            "doc_id": doc_id,
            "url": url,
            "title": configured_title or extracted_title,
            "configured_title": configured_title,
            "extracted_title": extracted_title,
            "category": source.get("category"),
            "fetched_at": utc_now_iso(),
            "status_code": status_code,
            "html_path": str(html_path.relative_to(ROOT)).replace("\\", "/"),
            "content_length": len(html_text),
            "error": error,
            "source_of": "config/sources.json",
            "crawled_links": False,
        }
        manifest_entries.append(entry)

        if status_code == 200 and not error:
            success_count += 1
            print(f"[OK] {doc_id} -> {url}")
        else:
            print(f"[WARN] {doc_id} -> {url} (status={status_code}, error={error})")

    manifest = {
        "phase": "scrape",
        "created_at": utc_now_iso(),
        "config_path": str(CONFIG_PATH.relative_to(ROOT)).replace("\\", "/"),
        "raw_dir": str(RAW_DIR.relative_to(ROOT)).replace("\\", "/"),
        "total_sources": len(manifest_entries),
        "success_count": success_count,
        "failure_count": len(manifest_entries) - success_count,
        "notes": [
            "Only URLs explicitly listed in config/sources.json were fetched.",
            "No internal links were crawled or scraped."
        ],
        "documents": manifest_entries,
    }
    write_json(MANIFEST_PATH, manifest)
    return manifest


if __name__ == "__main__":
    result = scrape_sources()
    print(
        json.dumps(
            {
                "manifest": str(MANIFEST_PATH.relative_to(ROOT)).replace("\\", "/"),
                "total_sources": result["total_sources"],
                "success_count": result["success_count"],
                "failure_count": result["failure_count"],
            },
            indent=2,
        )
    )
