"""Build readable, browser-only Catalog packages for the two desktop stores."""
import argparse
from hashlib import sha256
from io import BytesIO
import json
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

if __package__:
    from .release_files import ROOT, check_path, revision
else:
    from release_files import ROOT, check_path, revision

TARGETS = ("chrome", "firefox")
SHARED = ("icon16.png", "icon32.png", "icon48.png", "icon128.png", "palette.css",
          "scrollbars.css", "Values.txt", "LICENSE")
CATALOG = "https://www.rolimons.com/catalog*"


def manifest(target):
    if target not in TARGETS:
        raise ValueError("Unknown browser")
    base = json.loads((ROOT / "manifest.json").read_bytes())
    value = {key: base[key] for key in ("manifest_version", "name", "version", "icons", "action")}
    value.update(
        description="Filter the Rolimon’s catalog by price, copies, owners and sellers. Save filters and export matching item IDs.",
        permissions=["storage"],
        content_scripts=[
            dict(matches=[CATALOG], js=[name], world=world, run_at="document_idle")
            for name, world in (("content.js", "MAIN"), ("bridge.js", "ISOLATED"))
        ],
    )
    if target == "firefox":
        value["browser_specific_settings"] = {"gecko": {
            "id": "catalog@limdex.app", "strict_min_version": "140.0",
            "data_collection_permissions": {"required": ["none"]},
        }}
    else:
        value["minimum_chrome_version"] = "111"
    return value


def standalone(source, expected):
    """Strip only marked companion blocks and fail on incomplete source edits."""
    result = []
    count = 0
    skipping = False
    for line in source.splitlines(keepends=True):
        if line.strip() == "// @companion" and not skipping:
            skipping = True
            count += 1
        elif line.strip() == "// @end-companion" and skipping:
            skipping = False
        elif "@companion" in line or "@end-companion" in line:
            raise ValueError("Unexpected companion marker")
        elif not skipping:
            result.append(line)
    if skipping or count != expected:
        raise ValueError("Unexpected companion blocks")
    return "".join(result)


def payload(target):
    def text(name):
        return (ROOT / name).read_text(encoding="utf8")

    files = {name: (ROOT / name).read_bytes() if name.endswith(".png") else text(name).encode("utf8")
             for name in SHARED}
    html = text("popup.html")
    lines = [line for line in html.splitlines(keepends=True) if 'id="btn-app-export"' not in line]
    if len(lines) != len(html.splitlines()) - 1:
        raise ValueError("Expected one staging button")
    css = text("popup.css").replace("#btn-app-export", "#btn-copy")
    generated = {
        "manifest.json": json.dumps(manifest(target), ensure_ascii=False, indent=2) + "\n",
        "popup.html": "".join(lines), "popup.css": css,
        "popup.js": standalone(text("popup.js"), 4),
        "content.js": standalone(text("content.js"), 4),
        "bridge.js": text("stores/bridge.js"),
        "ATTRIBUTION.txt": text("docs/attribution.md"),
    }
    for name, source in generated.items():
        if any(token in source for token in ("btn-app-export", "sendNativeMessage", "nativeMessaging",
                                             "127.0.0.1", "rcf_allowed_items", "rcfSnapshotFilters")):
            raise ValueError(f"Companion integration remained in {name}")
        files[name] = source.encode("utf8")
    return files


def archive(files):
    buf = BytesIO()
    with ZipFile(buf, "w") as out:
        for filename, data in sorted(files.items()):
            info = ZipInfo(filename)
            info.create_system = 3
            info.external_attr = 0o100644 << 16
            out.writestr(info, data, compress_type=ZIP_DEFLATED)
    buf.seek(0)
    with ZipFile(buf) as check:
        if sorted(check.namelist()) != sorted(files) or any(check.read(f) != files[f] for f in files):
            raise RuntimeError("Store ZIP verification failed")
    return buf.getvalue()


def reviewer_sources():
    # No Git database, native host or dependency installation is needed to rebuild.
    names = (*SHARED, "manifest.json", "content.js", "popup.js", "popup.css", "popup.html",
             "stores/bridge.js", "tools/package_stores.py", "tools/release_files.py",
             "docs/attribution.md", "stores/BUILD.md")
    return {name: (ROOT / name).read_bytes() for name in names}


def package(from_source=False):
    source = {} if from_source else revision()
    out = ROOT / "build" / "stores"
    for folder in (out.parent, out):
        check_path(folder)
        folder.mkdir(exist_ok=True)
    packages = {target: payload(target) for target in TARGETS}
    if not from_source:
        packages["source"] = reviewer_sources()
    for target, files in packages.items():
        data = archive(files)
        version = json.loads(files["manifest.json"])["version"]
        name = f"limdex-catalog-{target}-{version}.zip"
        digest = sha256(data).hexdigest()
        record = {**source, "sha256": digest, "files": {
            k: sha256(v).hexdigest() for k, v in sorted(files.items())}}
        outputs = {name: data, name + ".sha256": f"{digest}  {name}\n".encode(),
                   name + ".build.json": (json.dumps(record, indent=2) + "\n").encode()}
        for filename, contents in outputs.items():
            check_path(out / filename)
            (out / filename).write_bytes(contents)
        print(name, digest)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--from-source", action="store_true",
                        help="Rebuild extension ZIPs from an extracted reviewer source archive")
    package(parser.parse_args().from_source)
