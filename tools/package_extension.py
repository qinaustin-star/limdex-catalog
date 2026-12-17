"""Create an unpacked Chrome extension from an explicit source allowlist."""
import json
import shutil

from release_files import ROOT, check_path, git, inventory, revision, write_archive

FILES = (
    "manifest.json", "presence.js", "bridge.js", "content.js", "deals_uncap.js", "profile.js",
    "icon16.png", "icon32.png", "icon48.png", "icon128.png", "palette.css",
    "popup.html", "popup.css", "popup.js", "scrollbars.css", "Values.txt",
    "rolimons_sync_host.py", "install_host.bat", "uninstall_host.bat", "run_host.bat",
    "register_host.py", "LICENSE",
)


def package():
    source = revision()
    out = ROOT / "build/rolimons-extension.zip"
    check_path(out.parent)
    folder = out.with_suffix("")
    folder.mkdir(parents=True, exist_ok=True)
    expected = set(FILES) | {"README.txt", "ATTRIBUTION.txt"}
    if inventory(folder) - expected - {"BUILD.json", "SHA256SUMS.txt"}:
        raise RuntimeError("Package folder contains unexpected files. Use a clean build directory.")
    manifest = json.loads((ROOT / "manifest.json").read_text(encoding="utf-8"))
    if (set(manifest["permissions"]) != {"activeTab", "nativeMessaging", "storage", "alarms"}
            or manifest.get("background") != {"service_worker": "presence.js"}
            or any(manifest.get(key) for key in ("host_permissions", "optional_host_permissions",
                                                "optional_permissions", "externally_connectable"))):
        raise RuntimeError("Review the extension permission changes before packaging")
    tracked = set(git("ls-files").splitlines())
    for name in FILES:
        check_path(ROOT / name)
        if name not in tracked:
            raise RuntimeError(f"Untracked package input: {name}")
        shutil.copyfile(ROOT / name, folder / name)
    shutil.copyfile(ROOT / "docs/attribution.md", folder / "ATTRIBUTION.txt")
    (folder / "README.txt").write_text(
        "Limdex Catalog for Chrome\n\n"
        "Chrome companion edition, ages 13+. Ages 13-17 need a parent or guardian to review\n"
        "and accept the terms with them. Adurite features in Market are for adults 18+ only.\n"
        "Terms: https://limdex.app/docs-terms.html\n\n"
        "Verify the ZIP hash and source commit before installing. Extract into Rolimons Extension.\n"
        "Open chrome://extensions, enable Developer mode, choose Load unpacked and select this folder.\n"
        "Reload the Rolimons catalog. Copy and Download work without the desktop app.\n\n"
        "An alarm tells Market that Catalog is available about once a minute via 127.0.0.1:5100.\n"
        "The signal carries no item IDs, filters or cookies. Disable Catalog in Chrome to stop it.\n\n"
        "Optional Windows staging needs Python 3.12 on PATH. Place Rolimons Extension beside\n"
        "Rolimons Ecosystem before loading it, then run install_host.bat and enter the ID\n"
        "shown for Limdex Catalog on chrome://extensions. Use only your own unpacked copy.\n"
        "Restart Chrome. Stage saves IDs and filters. In Market, open Adurite Deals > Catalog\n"
        "and choose Load staged items to apply IDs.\n"
        "To remove the current-user Chrome host, run uninstall_host.bat before deleting this folder.\n"
        "Credential Sync is a separate extension. See LICENSE and ATTRIBUTION.txt.\n",
        encoding="utf-8")
    write_archive(folder, expected, out, {
        **source, "product": manifest["name"], "version": manifest["version"],
        "version_name": manifest.get("version_name"), "platform": "Chrome MV3",
    })


if __name__ == "__main__":
    package()
