# Roadmap

| | Milestone | State |
|---|---|---|
| M0 | Plan | done |
| M1 | Core `otp-core`: patch list, download with resume + SHA-256, Ed25519, state | done |
| M2 | Apply engine: Thor merge into GRFs (plain and encrypted) through `rgrf-core`, check, atomic swap (old file replaced completely, optional `.bak`); loose-file Thor patches; `DATA.INI` writer | done, tested on synthetic GRFs and on the real 2.5 GB `data.grf` |
| M3 | CLI `otp`: `keygen`, `init`, `scan`, `publish` (`--dry-run`, `--json`), `patch`, `pack` | done, `tests/e2e.sh` |
| M3b | Classic Thor Patcher servers (`plist.txt`), removals (GRF entries, files, folders), cloud links, optional packs | done, `tests/e2e.sh` |
| M4 | Apps: **Patcher** (players) and **Patch Maker** (operators) in Tauri 2, themes, news and changelog | built for macOS and Windows x64 (cross-compiled); the Patcher was run on Windows 11 (x64 emulation) against an nginx container; UI logic also tested with a scripted DOM; **not yet clicked through by a person** |
| M5 | MCP server `otp-mcp` | done (smoke tested over stdio) |
| M6 | OdinGuard integration: `og grf-scan` hook in the Maker (`odinguard` in the project, before the patch list is written), signed `grf-manifest.json` in the site, check of the GRFs against it after patching | done, `tests/e2e.sh` (stand-in `og` and, with `OG=…`, the real one) |
| M7 | Self-update (signed) | **done (0.2.0)**: `patcher` in the list, `otp self-update`, loop guard; `tests/e2e.sh` and on Windows 11 in the VM (0.1.0 → 0.1.1 replaced itself once, restarted, patched; a wrong build stops with a warning) |
| M7b | Installers | planned |
| M12 | Languages: patcher window in English and German (Windows language or the player's choice), program messages translated, news/changelog per language (`lang`), pack titles (`titles`), more languages from the server's theme folder (`patcher-theme/locales/<code>.json`); Patch Maker: language per entry | **done (0.5.0)**: UI test (German, switching, filtering, a French file from the server), VM screenshot in German; the Patch Maker window itself stays English |
| M8 | Parallel downloads, bandwidth limit | **done (0.2.0)**: `parallel` (default 4), `max_kbps`; `tests/e2e.sh` (12 files with 6 at a time; 768 KiB at 256 KiB/s took ≥ 2 s), VM: 8 files in parallel equal to the master |
| M8b | MEGA file links | **done (0.2.0)**: API + AES-128-CTR + resume; e2e with a stand-in, and a real public MEGA file downloaded and resumed byte-identically; `otp fetch` to check any link |
| M8c | Binary deltas for single huge non-GRF files, zip/7z/rar input | planned |
| M10 | External files and the client package: `external` (big files such as `data.grf` only as hash + links, several links per file), `otp package` (ZIP of the published master for new players, checked against the list), `current_sha256` (a fresh install needs no patches), folder sync entries (`skin/x/*`) | **done (0.3.0)**: e2e, and with BurningRO's real client in the VM (719 MB package, 2.4 GB `data.grf` fetched from the second link, game started) |
| M9 | MidgardCP: `news_from` (news from `GET /api/v1/news`, HTML → patcher markup incl. headings, tables, relative links; the last news stay when the panel is down), `status_url` + `status_realm` (players online in the patcher), `otp news`, Maker fields, MCP. The signing key stays with the Patch Maker, never on the panel | **done (0.2.0)**: e2e, and against a running MidgardCP (dev): its two news articles and "51 online" shown in the patcher in the VM |
| M11 | Play guard and uploads: launch ticket (`OPENTHOR_LAUNCH` + `_patch/launch-<token>.ticket`) for a guard in the game, double-click guard, `max_instances`; `otp upload` / Maker *Upload* (rclone targets, GitHub releases, list last); the patcher is called `openthor.exe`; MCP `otp_package`, `otp_upload` | **done (0.4.0)**: unit tests, e2e (local rclone, stand-in `gh`, MCP), Windows 11 VM with OdinGuard's launcher module (direct start refused, Play started the game, a second Play refused); 0.4.2: elevated helper so the ticket survives the UAC prompt (found with BurningRO's live client) |
| M13 | Operations 0.6.1 to 0.7.0 | **done**: single instance with window raise (0.6.1); signed `sites` for a server move (0.6.2); faster start: one list read per check, list cache with `ETag`, state written only on change (0.6.3, measured in a Windows VM: `patch --dry-run` 0.9–1.2 s to 0.45 s); players online per realm (0.6.4); About dialog, desktop shortcut with the server icon, offered files (`data.grf` asked for once) and optional groups (music), first-start assistant, package without `data.grf` (0.6.5–0.7.0). `tests/e2e.sh` (incl. "a server move", "patch list cache"), 27 unit tests, UI smoke 86 checks |
| M9b | Launch tokens (password-less start after a web login) | later, needs a login-server change and its own security design |

## Known limits

* A patched GRF is **rewritten** (new file, check, swap). That is safe, and takes the time of copying the file
  (12 s for 2.5 GB on an SSD); Thor Patcher appended in place, which is faster but leaves a broken GRF if it is
  interrupted.
* Cloud drives (Google Drive, Dropbox, OneDrive) work through direct-download links but have quotas and can answer with a
  web page; they are untested with live links (MEGA was tested live). Check each link with `otp fetch`. See [HOSTING.md](HOSTING.md).
* No installer yet: ship the patcher in your client package; from then on it updates itself.
* The Windows programs are **not code-signed** (SmartScreen warns), and the apps have only run in a virtual machine, never on
  a real player's PC (slow lines, antivirus, locked files) and not been clicked through by a person. This is why 0.x is
  a **pre-release**; a stable v1.0 waits for both.
