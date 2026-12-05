"""Small HTTP helpers with retries. A plain file path (or file:// URL) is read from disk,
which lets the whole pipeline run offline against sample files."""
from __future__ import annotations

import json
import shutil
import time
from pathlib import Path
from urllib.parse import urlparse

import requests

from config import HEADERS


def _local(url: str) -> Path | None:
    if url.startswith("file://"):
        return Path(urlparse(url).path)
    if url.startswith("/") or url.startswith("."):
        return Path(url)
    return None


def get_json(url: str, params: dict | None = None, tries: int = 4):
    path = _local(url)
    if path is not None:
        data = json.loads(path.read_text())
        # emulate paging for local files: everything on the first page, nothing after
        if params and int(params.get("offset", params.get("skip", 0)) or 0) > 0:
            return [] if isinstance(data, list) else {**data, "results": []}
        return data
    for attempt in range(tries):
        try:
            r = requests.get(url, params=params, headers=HEADERS, timeout=120)
            if r.status_code == 404:
                return None
            r.raise_for_status()
            return r.json()
        except (requests.RequestException, ValueError):
            if attempt == tries - 1:
                raise
            time.sleep(5 * (attempt + 1))


def download(url: str, dest: Path, tries: int = 4) -> Path:
    path = _local(url)
    if path is not None:
        shutil.copyfile(path, dest)
        return dest
    for attempt in range(tries):
        try:
            with requests.get(url, headers=HEADERS, stream=True, timeout=600) as r:
                r.raise_for_status()
                with open(dest, "wb") as f:
                    for chunk in r.iter_content(1 << 20):
                        f.write(chunk)
            return dest
        except requests.RequestException:
            if attempt == tries - 1:
                raise
            time.sleep(10 * (attempt + 1))
