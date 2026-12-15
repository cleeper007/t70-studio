"""Put T70 Studio in the Dock exactly once, at the spot the old tile had (or at the end)."""
import plistlib, subprocess, sys

app = sys.argv[1].rstrip("/") + "/"
bundle_id = "com.cleeper007.t70studio"
url = "file://" + app.replace(" ", "%20")

raw = subprocess.run(["defaults", "export", "com.apple.dock", "-"], capture_output=True, check=True).stdout
dock = plistlib.loads(raw)
apps = dock.get("persistent-apps", [])

def is_ours(tile):
    td = tile.get("tile-data", {})
    return td.get("bundle-identifier") == bundle_id or "T70%20Studio.app" in td.get("file-data", {}).get("_CFURLString", "")

pos = next((i for i, t in enumerate(apps) if is_ours(t)), len(apps))
apps = [t for t in apps if not is_ours(t)]
apps.insert(min(pos, len(apps)), {
    "tile-type": "file-tile",
    "tile-data": {
        "bundle-identifier": bundle_id,
        "file-label": "T70 Studio",
        "file-type": 41,
        "file-data": {"_CFURLString": url, "_CFURLStringType": 15},
    },
})
dock["persistent-apps"] = apps
subprocess.run(["defaults", "import", "com.apple.dock", "-"], input=plistlib.dumps(dock), check=True)
subprocess.run(["killall", "Dock"], check=False)
print(f"Dock: T70 Studio at position {pos + 1}")
