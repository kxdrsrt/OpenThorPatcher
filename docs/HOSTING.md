# Hosting a patch site

The patch site is a folder:

```
patchlist.json          the list (signed)
patchlist.json.sig      its Ed25519 signature
patches/0001-data.thor  numbered by `otp publish`
files/odin.grf          whole files kept equal by hash
files/data.grf          (only with --full) whole GRFs for repair
```

Players need nothing but `https` access to it. **Static hosting is the recommended way**: your own web server, an
S3-compatible bucket (Cloudflare R2, Backblaze B2, MinIO), GitHub Releases/Pages, or a CDN. HTTP `Range` requests make
downloads resumable; several `base_urls` give you mirrors (see [Several sources](#several-sources-mirrors-and-the-master-version)).

## Where to put what

There are two different jobs, and they need different places:

1. **The first full client** (a zip of the master client, a few GB): every new player downloads it **once**, by hand, from
   your website. It does not have to be patchable and can sit anywhere that gives a direct download link: your own web
   server, Cloudflare R2 / Backblaze B2, a torrent, Google Drive, MEGA. The patcher is not involved.
2. **The patch site** (`patchlist.json`, small whole files, `.thor` diffs): the patcher reads it at every start. It must
   be plain `https` with direct file URLs.

Recommended for the patch site, in this order:

| Place | Why |
|---|---|
| **Your own server** (nginx, see [DEPLOY.md](DEPLOY.md), runs next to your game server) | Simplest, no limits but your line, `Range` works. The `deploy/` folder has the container. |
| **Cloudflare R2** (S3 compatible) | No traffic fees, a custom domain, fast worldwide. Good as the second source. |
| Backblaze B2 / MinIO / any S3 bucket | Same idea, cheap storage. |
| GitHub / GitLab repository | Free, versioned, public or private ([below](#github-and-gitlab)). Only for `patchlist.json` and the diffs: 100 MB per file in git. |
| Google Drive / Dropbox / OneDrive / MEGA | Works through share links ([Cloud drives](#cloud-drives)), but quotas and changing links make it the fragile choice. |

**MEGA (mega.nz) works as a source for single files** (since 0.2.0), with the URL map like the other cloud drives: paste
the file's link (`https://mega.nz/file/<id>#<key>`, the old `https://mega.nz/#!<id>!<key>` or `mega:<id>#<key>`). The
patcher asks MEGA's API for a temporary download address, decrypts the file (AES-128-CTR with the key from the link) and
checks the SHA-256 from the signed list as for every other source; interrupted downloads resume. The key never goes to
anyone but MEGA's own address scheme. Limits: free accounts have a **transfer quota** (the patcher says so clearly and
tries the next source), and **folder links are not supported** (every file needs its own link). Because `patchlist.json`
itself must be fetched at every start, put the list on a static host and use MEGA for the bigger files, or as the place
of the one-time full client. *Tested:* the end-to-end script against a local stand-in of MEGA's API (encryption, resume,
quota); a real public MEGA file was downloaded, decrypted to a valid ZIP and resumed byte-identically (`otp fetch`).

Normal patches are small: `otp publish` writes a `.thor` diff with only what changed (a 4-entry change to a 2.5 GB
`data.grf` is a 166-byte patch), so a patch site needs little space and little traffic. Whole GRFs are only uploaded with
`--full` (for repairing a damaged client) and can live on a bigger, slower place.

## The master client stays on your computer

The **master client** is the source of truth, but it is never uploaded as it is: `otp publish` turns it into the patch
site (signed `patchlist.json` with the SHA-256 of every file, the files, the `.thor` diffs). The patch list *is* the
published master: players are synced to the hashes in it, wherever the bytes come from. Keep a backup of the master folder
and of `site/state/` (the entry hashes the next diff is computed from); without `state/` the next publish starts a new
baseline.

What goes where, for a typical client (measured with BurningRO's: 3.2 GB, 4262 files):

| Part | How | Where |
|---|---|---|
| Custom GRFs (`cdata.grf` ~100 MB, `odin.grf`, `core.grf` …) | **packed, never unpacked**: big ones as Thor targets (only the changed entries travel), small ones synced whole | patch site |
| BGM, skins, `System/`, DLLs, `alpha.exe` | synced whole by hash (folders as `skin/name/*`) | patch site |
| `data.grf` (2.4 GB, 10 GB+ unpacked) | **external** (since 0.3.0): only size + SHA-256 + links in the list, never copied into the site | MEGA, a GitHub release (≤ 2 GB per file, so a release asset only after splitting, or another host), your server |
| Client package for new players | `otp package`: ZIP of the published master **without** external files, with the patcher and `patcher.json` (BurningRO: 719 MB) | MEGA, GitHub release, your website |

```json
"external": { "data.grf": ["https://mega.nz/file/ID#KEY", "https://dl.example.com/data.grf"] }
```

**A server whose players bring their own `data.grf`** (server hoppers already have one) lists it under `package_only` instead
(Patch Maker, file list: *Full client only*): it is not in the patch list, so the patcher never downloads, checks or
repairs it. `otp package` leaves it out (small client); `otp package --full` (alias of `--include-external`, Maker: *Full
client*) puts the master's copy in (full client). BurningRO ships both packages this way.

```json
"package_only": ["data.grf"]
```

**Better for most servers: offered once (0.7.0).** List the file under `offered` instead (Patch Maker, file list: *Offered
once*, with its download links; `otp upload --external` uploads it):

```json
"offered": { "data.grf": ["https://patch.example.com/base/data.grf"] },
"groups": [ { "id": "music", "title": "Music", "titles": { "de": "Musik" }, "default": true, "paths": ["BGM/*"] } ]
```

The patcher's **first-start assistant** (a new player with an empty folder) asks where to install (default
`%LOCALAPPDATA%\<server>`, no admin rights; the program copies itself and `patcher.json` there and restarts from it),
*Full client* (all groups and the offered files) or *Small client* (no groups, the player brings his own `data.grf`), and
whether to create the desktop shortcut. Later a missing offered file is asked for once, the settings list groups and offered
files, and *Play* is refused while an offered file is missing. So the website needs **one** download: the patcher
(`openthor.exe` + `patcher.json`, about 14 MB). `otp patch --with data.grf` / `--group music=off` do the same on the command
line. The packages stay possible: `otp package` leaves groups and offered files out, `--full` puts them in.

The package also carries a `DATA.INI` with the load order from the patch list (`data_ini`, optional packs at their
defaults), so a game started before the patcher ever ran does not invent its own (which would miss `cdata.grf` & co.).

A new player unpacks the package and starts the patcher; it sees that `data.grf` is missing, downloads it from the first
link that works (checked by its SHA-256) and is done. `otp package` refuses to pack a master that changed since the last
publish, so the package always matches the list; a player who installs an older package just gets the patches since then.
Change an external file rarely: every change is a full download for every player. Content that changes belongs into a
custom GRF (patched entry by entry).

*Tested:* `tests/e2e.sh` (external file with a dead first link, package without it, fresh install needs no patch, refusal
of an unpublished master, `skin/…/*` folder sync); on Windows 11 in the VM with BurningRO's real client: 719 MB package,
patcher fetched the 2.4 GB `data.grf` from the second link (the first answered 404) in 26 s over the local network,
SHA-256 equal to the master, the game started.

## Several sources (mirrors) and the master version

You can list more than one place. **Every source must hold the same site** (the same publish). What the patcher does with
them:

* **The patch list is read from all sources** and the one with the highest `serial` that has a valid signature wins
  (the first source wins a tie). `serial` grows by one with every publish that changes something. So a source that is
  down, slow or **behind** simply does not matter.
* **A client never goes back.** It remembers the serial of the last list it applied and refuses an older one ("every
  source is out of date"), also when only a stale source is reachable. A mirror that has not synced yet cannot roll players
  back to an old version.
* **Every file is checked by its SHA-256 from the signed list.** A mirror with an old, partial or damaged file is thrown
  away for that file and the next source is asked; only the master version is ever installed.
* A source that does not answer (connection refused, or **no data for 45 s**) is skipped for the rest of the run, so a dead
  mirror does not cost its timeout for every file. The player's cancel button keeps working while it waits.
* The source the winning list came from is asked first for the files.

Set it up in the Patch Maker (Hosting → *Mirrors*: the first is the primary, the others are written into `patcher.json` as
`fallback_urls`), or by hand:

```json
{
  "name": "MyRO",
  "patch_url": "https://patch.myro.example/",
  "fallback_urls": ["https://myro.r2.example.com/patch/", "gh:me/patches@main"],
  "pub_key": "<hex>",
  "proxy": "http://proxy.example:3128"
}
```

On the command line: `otp patch --url <primary> --fallback-url <second> --fallback-url <third> ...`.

**Publishing to several places without ever showing a half-uploaded site:** publish once, then upload `files/` and `patches/`
to every source **first** and `patchlist.json` + `patchlist.json.sig` **last**. A client that sees the new list can then
always find the files it names. `otp upload` (and the Patch Maker's *Upload* card) does exactly that, see
[Uploading](#uploading-otp-upload).

A token for a private host (`headers`) is only sent to `patch_url`'s host unless you list others in `header_hosts`, so a
GitHub token never goes to the second source.

**Proxy:** without a setting the system proxy (Windows settings, `HTTP_PROXY` / `HTTPS_PROXY`) is used. `"proxy"` in
`patcher.json` (or `--proxy`) forces one (`http://`, `https://` or `socks5://`).

*Tested:* the end-to-end script covers a stale first source with a current fallback, a client refusing an older list than the
one it applied, a missing primary, and a damaged file on one source (`tests/e2e.sh`). The 45-second stall limit and the proxy
setting are in the code and have **not** been tested against a real stalled server or a real proxy.

## Fast starts: the patch list is cached (0.6.3)

The patch list of a big client is about 1 MB. The patcher keeps the last verified copy in `_patch/cache/` together with the
server's `ETag` and asks "still current?" (`If-None-Match`) on the next start; most starts get a short `304` and transfer
nothing. The small `.sig` file is always fetched and the signature is checked against the copy every time, so a damaged or
swapped copy is never trusted (it is dropped and the list is fetched in full). Any web server that sends `ETag` (nginx, Apache,
GitHub Pages, Cloudflare) works without setup; a server without it just sends the whole list as before. The patcher also reads
the list once per start (the check and the patching share it), and writes `_patch/state.json` only when something changed.

*Tested:* `tests/e2e.sh` ("patch list cache"): one request per run, `304` on the next start, state file untouched, damaged copy
refetched, a new list arrives. Measured in a Windows VM against the live site: `otp patch --dry-run` on a 4,300-file client
about 0.9–1.2 s before, 0.45 s after.

## Moving the patch site to another address (server move, 0.6.2)

The address in a player's `patcher.json` cannot be changed from outside, so a move needs the **old address to stay up long
enough for one publish**. Do it in this order:

1. Set up the new host (same site layout) and upload the site folder there (`otp upload`, or copy it). Keep the state folder
   `state/` with it: the serial must continue, not restart.
2. In the Patch Maker (*Hosting → Other addresses of this patch site*) or in `otp-project.json` (`"sites": ["https://new/"]`)
   add the new address and **publish** once. The new address is now in the signed patch list (`sites`). Upload that list to
   **both** hosts.
3. Players' patchers read it at their next start and remember the address. From then on they use it whenever the old one does
   not answer, and a list from the new host (a higher serial) wins like any other source.
4. When you are sure that your players have started the patcher since then, shut the old host down. A player who did not
   start it in between still has only the old address: give them a new `openthor.exe` + `patcher.json` (the Maker's
   *Client package*, which also lists the other addresses as `fallback_urls`) or move the old domain to the new host.
5. Later you can take the old address out of `base_urls` and publish again: the remembered addresses follow the newest list, so
   a dropped one disappears from the clients.

Things that make it easier: use **your own domain** for `patch_url` from the start (then a move is a DNS change, nothing to do
at the players), and keep at most six extra addresses (a dead one costs its connect timeout at every start).

*Tested:* `tests/e2e.sh` (section "a server move"): a client with only the old address learns the new one from the signed
list, the old address disappears, the client still patches from the remembered one; a dropped address is forgotten; a bad
address (`ftp://`) is refused when publishing. Not tested against real hosts.

## Uploading (`otp upload`)

Since 0.4.0 the Patch Maker (Hosting → *Upload*) and `otp upload` copy everything to its places, so nothing has to be
dragged into a web interface by hand. Targets are written into the project:

```json
"upload": {
  "site":     ["myserver:/var/www/patch", "r2:myro-patch"],
  "package":  ["gh-release:me/myro-client@client-2026-11", "mega:MyRO"],
  "external": ["mega:MyRO/base", "gh-release:me/myro-client@base"]
}
```

| Target | Means |
|---|---|
| `remote:path` | an [rclone](https://rclone.org) remote you set up once with `rclone config`: SFTP to your own server, Cloudflare R2/S3, MEGA, Google Drive, Dropbox, OneDrive, FTP … A plain folder path works too |
| `gh-release:owner/repo@tag` | a GitHub release (created if it is missing), uploaded with the `gh` program; files are replaced (`--clobber`) |

```sh
otp upload --project otp-project.json --site                  # patch site: files and patches first, the list last
otp upload --project otp-project.json --package MyRO.zip      # the client package from `otp package`
otp upload --project otp-project.json --external              # data.grf and other external files
```

* The site upload leaves out `state/` (it stays on your PC) and copies `patchlist.json` + `.sig` only after everything else
  succeeded on that target.
* For package and external uploads the public link is printed when the host has one (`rclone link`, the release asset
  URL). Put the external links into the project's `external` map and publish again.
* rclone and gh keep their own logins (`rclone config`, `gh auth login`); OpenThor never sees or stores a password. Paths
  to the programs can be set with `upload.rclone` / `upload.gh`.
* GitHub releases take files up to 2 GB; a `data.grf` of 2.4 GB does not fit, MEGA or your own server does.
* The MCP server has the same as `otp_upload` and `otp_package`.

*Tested:* `tests/e2e.sh` uploads to two local rclone targets (list last, `state/` left out, a client patches from the
uploaded copy), an external file, and a package to a folder and to a GitHub release (with a stand-in `gh`). Real SFTP, R2,
MEGA and GitHub uploads have **not** been run yet.

## Cloud drives

A cloud drive gives every file its **own** share link instead of a folder structure, so the patcher cannot guess the
address of `patches/0002-data.thor`. The project therefore has a **URL map** (Patch Maker → Hosting → *Cloud links*):

1. Publish. The Hosting page lists every file that has to be uploaded.
2. Upload them, copy each file's share link into the table (or `url_map` in `otp-project.json`).
3. Publish again. `patchlist.json` now carries a full link per file; mirrors are not needed.
4. Upload `patchlist.json` and `patchlist.json.sig`, and put their share links into the player's `patcher.json` as
   `list_url` (the signature link is `list_url` + `.sig` unless `sig_url` is given).

Links are converted to direct downloads automatically:

| Provider | Link you paste | What the patcher uses |
|---|---|---|
| Google Drive | `https://drive.google.com/file/d/ID/view`, `…?id=ID`, `gdrive:ID` | `drive.usercontent.google.com/download?id=ID&export=download&confirm=t` |
| Dropbox | `…?dl=0` | `…?dl=1` |
| OneDrive | `onedrive.live.com/redir?…` | `…/download?…` |
| MEGA | `https://mega.nz/file/ID#KEY`, `mega:ID#KEY` | MEGA API (`"a":"g"`) → temporary address, decrypted while downloading |
| GitHub Releases, S3, R2, own server | direct URL | unchanged |

**Be honest about the limits.** Cloud drives are the fragile option:

* Google Drive throttles files that many people download (quota) and can answer with a web page; the patcher detects
  that, discards it and says so, but cannot work around it.
* A file you re-upload gets a new link on most drives, so the URL map must be updated after every publish. Google Drive
  keeps the link if you replace the file through *Manage versions*.
* Big GRFs are never sent whole during normal patching (only `.thor` diffs), which is what keeps cloud quotas workable.
* MEGA: transfer quota per IP for free accounts; a new upload is a new link.
* The cloud conversion is covered by unit tests of the link rewriting and an end-to-end test with local file links.
  MEGA was tested against the live service (a public file, see above). Google Drive, Dropbox and OneDrive have **not**
  been tested with a live link yet. Check your own links before publishing: `otp fetch --url <link> --out test.bin`
  downloads one link exactly as the patcher does and prints size and SHA-256 (a page instead of the file is reported).

For anything with more than a few dozen players use a static host.

## GitHub and GitLab

Both work as a plain static host. Use the shorthands in `base_urls` / `list_url`:

| Shorthand | Resolves to |
|---|---|
| `gh:owner/repo@main` | `https://raw.githubusercontent.com/owner/repo/main/` |
| `gl:group/project@main` | `https://gitlab.com/group/project/-/raw/main/` |

**Publishing.** Set *Git hosting* in the Patch Maker (or `"git_push": true` in `otp-project.json`): after each publish
the site folder is committed and pushed with **your own git login** (OpenThor never sees your credentials; `state/` is
git-ignored automatically). Without it, commit and push the site folder yourself.

**Private repository.** The player needs a read access. Create a **read-only** token (GitHub fine-grained token with
*Contents: read*, GitLab project access token with `read_repository`) and put it into the client's `patcher.json`:

```json
{ "headers": { "Authorization": "Bearer ghp_xxx" }, "header_hosts": ["raw.githubusercontent.com"] }
```

GitLab uses `{ "PRIVATE-TOKEN": "glpat-xxx" }` with `gitlab.com`. The CLI takes `--header "Name: value" --header-host host`.
The header is sent **only** to the listed hosts and never to a redirect target (redirects are followed manually).
A 401/403 is reported as "access denied".

**Limits, honestly.**

* The token is in `patcher.json`, so **every player can read it**. Use a read-only token on a repo that holds only
  patch data, and rotate it when a player leaves. For real secrecy put a small authenticated proxy in front.
* GitHub rejects files over 100 MB in git; use `.thor` diffs (small) and keep full GRFs elsewhere, or use Releases
  through the URL map (release assets are flat, so every file needs its own entry).
* Raw endpoints are rate limited and are not a CDN: fine for a test server, use a static host or R2 for a big player base.
* The git push, the shorthands and the header/redirect logic are covered by local end-to-end tests (a fake private
  host and a local git remote). They have **not** been tried against the live GitHub/GitLab services.

## Which file goes where

* `--thor` GRFs (big, patched entry by entry): `patches/…` only. Add `--full` to also publish the whole GRF for repair.
* `--sync` files: `files/<path>`.
* The first publish of a GRF records a **baseline**: players must start from that exact version (your client package).
  A later publish writes a `.thor` per change.
