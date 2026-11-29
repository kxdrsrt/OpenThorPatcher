//! The operator's project file (`otp-project.json`): everything `otp publish` and the Patch Maker need.

use crate::patchlist::{ChangeEntry, ClientCfg, DataIniCfg, LinkItem, NewsItem, ServerEntry};
use crate::{io_err, Result};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

fn yes() -> bool {
    true
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Project {
    pub server: String,
    /// The master client: the folder you keep up to date. Players are synced to it.
    pub client: PathBuf,
    /// Where the patch site is written (upload this folder, or parts of it, to your host).
    pub site: PathBuf,
    /// Mirror base URLs, first one is tried first. May be empty when every file has a full link in `url_map`.
    #[serde(default)]
    pub base_urls: Vec<String>,
    /// Other addresses of the same patch site (published in the patch list as `sites`): players' patchers remember them and
    /// fall back to them when the address in their `patcher.json` stops answering (a server move).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub sites: Vec<String>,
    /// GRFs (relative to the master client) patched entry by entry with Thor patches.
    #[serde(default)]
    pub thor: Vec<String>,
    /// Files synced whole by hash (small GRFs, dll, exe).
    #[serde(default)]
    pub sync: Vec<String>,
    /// Paths removed from player clients (`dir/*` = whole folder).
    #[serde(default)]
    pub remove: Vec<String>,
    /// Secret signing key file (`signing.seed`); never leaves the operator's machine.
    #[serde(default)]
    pub signing_seed: Option<PathBuf>,
    /// Also publish whole GRFs so a damaged client can be repaired without reinstalling.
    #[serde(default)]
    pub full: bool,
    #[serde(default)]
    pub news_url: String,
    #[serde(default)]
    pub notice: String,
    #[serde(default)]
    pub game: Option<ClientCfg>,
    #[serde(default)]
    pub data_ini: Option<DataIniCfg>,
    /// Site-relative path (`files/odin.grf`, `patches/0001-data.thor`) → full link, for cloud hosting where every file has
    /// its own share link (Google Drive, Dropbox, OneDrive).
    #[serde(default)]
    pub url_map: BTreeMap<String, String>,
    #[serde(default = "yes")]
    pub allow_patching: bool,
    #[serde(default)]
    pub message: String,
    /// After publishing, commit and push the site folder (it must be a git working tree, for a GitHub/GitLab patch repository).
    /// Your own git login does the pushing, so a private repository needs no token here.
    #[serde(default)]
    pub git_push: bool,
    #[serde(default)]
    pub servers: Vec<ServerEntry>,
    #[serde(default)]
    pub website: String,
    #[serde(default)]
    pub links: Vec<LinkItem>,
    #[serde(default)]
    pub news: Vec<NewsItem>,
    #[serde(default)]
    pub changelog: Vec<ChangeEntry>,
    /// OdinGuard Anti Cheat (optional, needs its `og` program, no build dependency): after a publish the GRFs of the
    /// master client enter the OdinGuard profile (`og grf-scan --keep-previous`) and `grf-manifest.json` (the GRF
    /// versions the server accepts) is written to the site.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub odinguard: Option<OdinGuardCfg>,
    /// News are taken from this web panel URL at every publish (MidgardCP: `https://cp.example/api/v1/news?realm=hr&limit=10`)
    /// instead of `news`. When the panel cannot be reached the news of the last publish stay.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub news_from: String,
    /// JSON status of the panel (MidgardCP `https://cp.example/api/v1/status`) shown by the patcher.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub status_url: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub status_realm: String,
    /// Big files that are not part of the patch site (`data.grf`): path → download links (MEGA, a GitHub release, any
    /// https). The list carries their size and SHA-256; a player who lacks the file or has another version gets it from
    /// the first link that works. Publish never copies them. Change such a file rarely: every change is a full download.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub external: BTreeMap<String, Vec<String>>,
    /// Optional file groups the player can switch off (music `BGM/*`): the files stay in the patch list, tagged with the
    /// group; a player who switched it off gets none of them. Also left out of the package without `include_external`.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub groups: Vec<crate::patchlist::FileGroup>,
    /// Big files the patcher offers once (`data.grf`): path → download links. The list carries size, SHA-256 and links; the
    /// patcher downloads such a file only when the player asks (first start: "download ours" or "I have my own"), and never
    /// checks, patches or repairs it afterwards. Publish never copies them. They are in the full package like `package_only`.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub offered: BTreeMap<String, Vec<String>>,
    /// Files the patcher never touches (not in the patch list, never downloaded or repaired): `data.grf` of a server whose
    /// players bring their own. Only the full client package (`include_external`) contains them, taken from the master.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub package_only: Vec<String>,
    /// Where `otp upload` (and the Patch Maker's Upload buttons) put the site, the client package and external files.
    #[serde(default, skip_serializing_if = "UploadCfg::is_empty")]
    pub upload: UploadCfg,
    /// Patcher programs to offer as a self-update (written to `patcher/` of the site).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub patcher: Option<PatcherCfg>,
}

/// Upload targets: rclone destinations (`remote:path`, a local folder) or `gh-release:owner/repo@tag`. See [`crate::upload`].
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
pub struct UploadCfg {
    /// the patch site (every target is a full copy; the first is usually `patch_url`)
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub site: Vec<String>,
    /// the client package for new players
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub package: Vec<String>,
    /// external files (`data.grf`)
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub external: Vec<String>,
    /// path of rclone / gh when they are not in PATH
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rclone: Option<PathBuf>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub gh: Option<PathBuf>,
}

impl UploadCfg {
    pub fn is_empty(&self) -> bool {
        self.site.is_empty()
            && self.package.is_empty()
            && self.external.is_empty()
            && self.rclone.is_none()
            && self.gh.is_none()
    }
}

/// The patcher builds that players get through the self-update.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct PatcherCfg {
    /// version of these builds (`0.2.0`); a patcher with an older version replaces itself
    pub version: String,
    /// platform (`windows-x64`, `macos-arm64`, ...) → program file on the operator's disk
    pub files: BTreeMap<String, PathBuf>,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub notes: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct OdinGuardCfg {
    /// the `.profile.toml` of the server
    pub profile: PathBuf,
    /// path of the `og` program (default: `og` from PATH)
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub og: Option<PathBuf>,
    /// also store the full SHA-256 of every GRF (slower for big GRFs, `og grf-scan --full`)
    #[serde(default)]
    pub full: bool,
    /// GRFs players may lack (e.g. an optional competitive pack)
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub optional: Vec<String>,
    /// GRFs the server does not check (players bring their own, e.g. `data.grf`): not scanned into the profile
    /// (`og grf-scan --skip`), so the guard only logs them instead of kicking a different version.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub skip: Vec<String>,
}

impl Project {
    pub fn new(server: &str, client: PathBuf, site: PathBuf) -> Self {
        Self {
            server: server.into(),
            client,
            site,
            base_urls: vec![],
            sites: vec![],
            thor: vec![],
            sync: vec![],
            remove: vec![],
            signing_seed: None,
            full: false,
            news_url: String::new(),
            notice: String::new(),
            game: None,
            data_ini: None,
            url_map: BTreeMap::new(),
            allow_patching: true,
            message: String::new(),
            git_push: false,
            servers: vec![],
            website: String::new(),
            links: vec![],
            news: vec![],
            changelog: vec![],
            odinguard: None,
            news_from: String::new(),
            status_url: String::new(),
            status_realm: String::new(),
            external: BTreeMap::new(),
            package_only: Vec::new(),
            offered: BTreeMap::new(),
            groups: Vec::new(),
            upload: UploadCfg::default(),
            patcher: None,
        }
    }

    /// Relative paths are resolved against the folder of the project file.
    pub fn load(path: &Path) -> Result<Self> {
        let b = std::fs::read(path).map_err(|e| io_err(path, e))?;
        let mut p: Project = serde_json::from_slice(&b)?;
        let base = path.parent().unwrap_or(Path::new("."));
        let fix = |x: &mut PathBuf| {
            if x.is_relative() {
                *x = base.join(&*x);
            }
        };
        fix(&mut p.client);
        fix(&mut p.site);
        if let Some(s) = p.signing_seed.as_mut() {
            fix(s);
        }
        if let Some(pc) = p.patcher.as_mut() {
            for f in pc.files.values_mut() {
                fix(f);
            }
        }
        if let Some(o) = p.odinguard.as_mut() {
            fix(&mut o.profile);
            if let Some(og) = o.og.as_mut() {
                // a bare program name is looked up in PATH
                if og.components().count() > 1 {
                    fix(og);
                }
            }
        }
        Ok(p)
    }

    pub fn save(&self, path: &Path) -> Result<()> {
        if let Some(d) = path.parent() {
            std::fs::create_dir_all(d).map_err(|e| io_err(d, e))?;
        }
        let tmp = path.with_extension("json.tmp");
        std::fs::write(&tmp, serde_json::to_vec_pretty(self)?).map_err(|e| io_err(&tmp, e))?;
        std::fs::rename(&tmp, path).map_err(|e| io_err(path, e))
    }
}

/// How the Patch Maker suggests handling a file of the master client.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Suggest {
    /// A big GRF: patched entry by entry (only the changed files are downloaded).
    Thor,
    /// A small file: synced whole when its hash changes.
    Sync,
    /// Not synced (saves, logs, screenshots, backups).
    Ignore,
}

#[derive(Debug, Clone, Serialize)]
pub struct ScanItem {
    pub path: String,
    pub size: u64,
    pub suggest: Suggest,
}

const IGNORE_DIRS: &[&str] = &[
    "screenshot",
    "replay",
    "savedata",
    "_patch",
    "memo",
    "_tmpemblem",
    "emblem",
    "_backup",
    "backup",
];

/// Lists the master client folder (top level and one folder deep for loose files) with a suggestion per file.
/// Total size and number of files below a folder.
pub fn folder_size(dir: &Path) -> (u64, usize) {
    let (mut size, mut n) = (0, 0);
    for f in folder_files(dir) {
        size += std::fs::metadata(&f).map(|m| m.len()).unwrap_or(0);
        n += 1;
    }
    (size, n)
}

/// Every file below `dir` (recursive, sorted), without temporary files.
pub fn folder_files(dir: &Path) -> Vec<PathBuf> {
    let mut out = Vec::new();
    let mut stack = vec![dir.to_path_buf()];
    while let Some(d) = stack.pop() {
        for e in std::fs::read_dir(&d).into_iter().flatten().flatten() {
            let p = e.path();
            let lower = e.file_name().to_string_lossy().to_ascii_lowercase();
            if p.is_dir() {
                stack.push(p);
            } else if ![".part", ".bak", ".log", ".tmp"]
                .iter()
                .any(|x| lower.ends_with(x))
                && lower != ".ds_store"
                && lower != "thumbs.db"
            {
                out.push(p);
            }
        }
    }
    out.sort();
    out
}

pub fn scan_client(dir: &Path) -> Result<Vec<ScanItem>> {
    let mut out = Vec::new();
    fn walk(root: &Path, dir: &Path, depth: u32, out: &mut Vec<ScanItem>) -> Result<()> {
        let rd = std::fs::read_dir(dir).map_err(|e| io_err(dir, e))?;
        for ent in rd.flatten() {
            let p = ent.path();
            let name = ent.file_name().to_string_lossy().to_string();
            let lower = name.to_ascii_lowercase();
            let rel = p
                .strip_prefix(root)
                .unwrap_or(&p)
                .to_string_lossy()
                .replace('\\', "/");
            if p.is_dir() {
                if IGNORE_DIRS.iter().any(|d| lower.starts_with(d)) || lower == "data" && depth == 0
                {
                    continue;
                }
                if depth < 2 {
                    walk(root, &p, depth + 1, out)?;
                } else {
                    // deeper folders (skins, themes) are one entry: `folder/*` syncs every file in it
                    let (size, _) = folder_size(&p);
                    out.push(ScanItem {
                        path: format!("{rel}/*"),
                        size,
                        suggest: Suggest::Sync,
                    });
                }
                continue;
            }
            let size = ent.metadata().map(|m| m.len()).unwrap_or(0);
            let ext = lower.rsplit('.').next().unwrap_or("");
            let suggest = if lower.ends_with(".bak")
                || lower.ends_with(".log")
                || lower.ends_with(".tmp")
                || lower.contains("otp-new")
                || lower.ends_with(".part")
            {
                Suggest::Ignore
            } else if matches!(ext, "grf" | "gpf") && size > 64 << 20 {
                Suggest::Thor
            } else {
                Suggest::Sync
            };
            out.push(ScanItem {
                path: rel,
                size,
                suggest,
            });
        }
        Ok(())
    }
    walk(dir, dir, 0, &mut out)?;
    out.sort_by(|a, b| {
        a.path
            .to_ascii_lowercase()
            .cmp(&b.path.to_ascii_lowercase())
    });
    Ok(out)
}
