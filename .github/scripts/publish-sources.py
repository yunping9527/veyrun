"""Mirror the pinned upstream archives without executing third-party code."""
import concurrent.futures
import hashlib
import io
import json
import os
from pathlib import Path
import re
import subprocess
import tarfile
import time
import urllib.parse
import urllib.request

root = Path.cwd()
tag = os.environ.get("RELEASE_TAG", "v0.2.0")
if not re.fullmatch(r"v[0-9]+\.[0-9]+\.[0-9]+", tag):
    raise ValueError("Expected a version tag")
version = tag[1:]
folder = root / ".source-mirror"
archives = folder / "archives"
output = folder / "output"
archives.mkdir(parents=True, exist_ok=True)
output.mkdir(exist_ok=True)
entries = {}
for package in json.loads((root / "docs/provenance/guest-sources.json").read_text())["packages"]:
    for item in package["files"]:
        entries[item["sha256"]] = item
for item in json.loads((root / "docs/provenance/runtime-sources.json").read_text()):
    hashes = {value["algorithm"]: value["checksumValue"] for value in item["checksums"]}
    if "SHA256" not in hashes:
        raise ValueError("Missing runtime source checksum: " + item["name"])
    entries[hashes["SHA256"]] = {
        "filename": item["name"] + "-" + item["versionInfo"] + "-" + item["downloadLocation"].rsplit("/", 1)[-1],
        "url": item["downloadLocation"],
        "sha256": hashes["SHA256"],
    }
items = sorted(entries.values(), key=lambda item: item["sha256"])


def fetch(item):
    name, sha = item["filename"], item["sha256"]
    if not re.fullmatch(r"[a-f0-9]{64}", sha) or Path(name).name != name or name in (".", ".."):
        raise ValueError("Unsafe source entry")
    url = urllib.parse.urlsplit(item["url"])
    if url.scheme != "https" or url.username or url.password:
        raise ValueError("Expected a public HTTPS source")
    target = archives / (sha + "-" + name)
    if target.exists() and hashlib.file_digest(target.open("rb"), "sha256").hexdigest() == sha:
        return target
    for attempt in range(4):
        try:
            req = urllib.request.Request(item["url"], headers={"User-Agent": "Veyrun-source-mirror/" + version})
            digest = hashlib.sha256()
            with urllib.request.urlopen(req, timeout=120) as response, target.open("wb") as out:
                while chunk := response.read(1024 * 1024):
                    out.write(chunk)
                    digest.update(chunk)
            if digest.hexdigest() != sha:
                raise ValueError("Source checksum mismatch: " + name)
            return target
        except Exception:
            target.unlink(missing_ok=True)
            if attempt == 3:
                raise
            time.sleep(2 ** attempt)


with concurrent.futures.ThreadPoolExecutor(max_workers=20) as executor:
    for number, _ in enumerate(executor.map(fetch, items), 1):
        if number % 100 == 0 or number == len(items):
            print("Verified source archives", number, "/", len(items), flush=True)


class Parts:
    def __init__(self):
        self.limit = 1800 * 1024 * 1024
        self.files = []
        self.file = None
        self.sha = hashlib.sha256()
        self.total = 0

    def writable(self):
        return True

    def write(self, data):
        self.sha.update(data)
        self.total += len(data)
        view = memoryview(data)
        while view:
            if self.file is None or self.file.tell() == self.limit:
                if self.file:
                    self.file.close()
                path = output / ("Veyrun-" + version + "-third-party-sources.tar.part" + str(len(self.files) + 1).zfill(2))
                self.files.append(path)
                self.file = path.open("wb")
            count = min(len(view), self.limit - self.file.tell())
            self.file.write(view[:count])
            view = view[count:]
        return len(data)

    def close(self):
        if self.file:
            self.file.close()


parts = Parts()
with tarfile.open(fileobj=parts, mode="w|") as archive:
    def add(name, path=None, data=None):
        info = tarfile.TarInfo("veyrun-third-party-sources/" + name)
        info.uid = info.gid = info.mtime = 0
        info.uname = info.gname = "root"
        info.mode = 0o644
        info.size = path.stat().st_size if path else len(data)
        if path:
            with path.open("rb") as source:
                archive.addfile(info, source)
        else:
            archive.addfile(info, io.BytesIO(data))

    add("source-index.json", data=(json.dumps(items, indent=2) + "\n").encode())
    for name in ["THIRD_PARTY.md", "desktop/runtime-lock.json", "docs/provenance/guest-packages.json", "docs/provenance/guest-sources.json", "docs/provenance/runtime-sources.json"]:
        add(name, path=root / name)
    for directory in ["guests", "scripts", "lib"]:
        for path in sorted((root / directory).rglob("*")):
            if path.is_file() and not path.is_symlink() and "__pycache__" not in path.parts and path.suffix != ".pyc":
                add(path.relative_to(root).as_posix(), path=path)
    for item in items:
        name = item["sha256"] + "-" + item["filename"]
        add("archives/" + name, path=archives / name)
        (archives / name).unlink()
parts.close()
manifest = {"version": version, "archive": "Veyrun-" + version + "-third-party-sources.tar", "bytes": parts.total, "sha256": parts.sha.hexdigest(), "archiveCount": len(items), "parts": []}
for path in parts.files:
    manifest["parts"].append({"filename": path.name, "bytes": path.stat().st_size, "sha256": hashlib.file_digest(path.open("rb"), "sha256").hexdigest()})
manifest_path = output / "third-party-sources.json"
manifest_path.write_text(json.dumps(manifest, indent=2) + "\n")
sum_path = output / "third-party-sources.SHA256SUMS"
sum_path.write_text("".join(item["sha256"] + "  " + item["filename"] + "\n" for item in manifest["parts"]) + hashlib.sha256(manifest_path.read_bytes()).hexdigest() + "  " + manifest_path.name + "\n")
print("Source mirror prepared", len(items), "archives in", len(parts.files), "parts", flush=True)
if os.environ.get("PUBLISH_SOURCES") == "1":
    release = json.loads(subprocess.check_output(["gh", "release", "view", tag, "--json", "isDraft"]))
    if not release["isDraft"]:
        raise ValueError("Source mirror publication requires a draft release")
    for path in [*parts.files, manifest_path, sum_path]:
        subprocess.run(["gh", "release", "upload", tag, str(path), "--clobber"], check=True)
    remote = json.loads(subprocess.check_output(["gh", "release", "view", tag, "--json", "assets"]))
    actual = {item["name"]: item for item in remote["assets"]}
    for path in [*parts.files, manifest_path, sum_path]:
        item = actual.get(path.name, {})
        if item.get("size") != path.stat().st_size or item.get("digest") != "sha256:" + hashlib.file_digest(path.open("rb"), "sha256").hexdigest():
            raise ValueError("Remote source mirror verification failed: " + path.name)
    print("All source mirror assets verified remotely", flush=True)
