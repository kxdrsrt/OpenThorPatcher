//! Desktop shortcut with the server's own icon.
//!
//! * The operator turns a logo (PNG, JPEG, BMP or ICO) into `patcher-theme/shortcut.ico` ([`ico_from_image`]); it ships
//!   with the theme folder like any other file.
//! * The player's patcher creates the `.lnk` on the desktop ([`create_desktop_shortcut`], Windows only). The icon file
//!   is local to the client folder, which is what Windows needs: icons of shortcuts that point at network shares (a
//!   Parallels or SMB folder) are not loaded reliably.

use std::path::{Path, PathBuf};

/// Where the shortcut icon lives, relative to the client folder.
pub const ICON_FILE: &str = "patcher-theme/shortcut.ico";

/// The sizes of the icon file. 16 to 48 px are stored as plain bitmaps (what every shell loads), 256 px as PNG.
const SIZES: [u32; 5] = [16, 24, 32, 48, 256];

/// Converts a picture into a Windows icon file (16, 24, 32, 48 and 256 px). The picture is fitted into a square,
/// transparent areas stay transparent.
pub fn ico_from_image(bytes: &[u8]) -> Result<Vec<u8>, String> {
    let img =
        image::load_from_memory(bytes).map_err(|e| format!("cannot read the picture: {e}"))?;
    let rgba = img.to_rgba8();
    let side = rgba.width().max(rgba.height());
    if side < 16 {
        return Err("the picture is smaller than 16 x 16 px".into());
    }
    let mut square = image::RgbaImage::new(side, side);
    image::imageops::overlay(
        &mut square,
        &rgba,
        i64::from((side - rgba.width()) / 2),
        i64::from((side - rgba.height()) / 2),
    );
    let mut entries: Vec<(u32, Vec<u8>)> = Vec::new();
    for size in SIZES {
        let scaled =
            image::imageops::resize(&square, size, size, image::imageops::FilterType::Lanczos3);
        let data = if size == 256 {
            png(&scaled)?
        } else {
            dib(&scaled)
        };
        entries.push((size, data));
    }
    let mut out = Vec::new();
    out.extend_from_slice(&0u16.to_le_bytes());
    out.extend_from_slice(&1u16.to_le_bytes());
    out.extend_from_slice(&(entries.len() as u16).to_le_bytes());
    let mut offset = 6 + 16 * entries.len() as u32;
    for (size, data) in &entries {
        let dim = if *size >= 256 { 0 } else { *size as u8 };
        out.extend_from_slice(&[dim, dim, 0, 0]);
        out.extend_from_slice(&1u16.to_le_bytes());
        out.extend_from_slice(&32u16.to_le_bytes());
        out.extend_from_slice(&(data.len() as u32).to_le_bytes());
        out.extend_from_slice(&offset.to_le_bytes());
        offset += data.len() as u32;
    }
    for (_, data) in entries {
        out.extend_from_slice(&data);
    }
    Ok(out)
}

fn png(img: &image::RgbaImage) -> Result<Vec<u8>, String> {
    let mut buf = std::io::Cursor::new(Vec::new());
    img.write_to(&mut buf, image::ImageFormat::Png)
        .map_err(|e| e.to_string())?;
    Ok(buf.into_inner())
}

/// A 32-bit bottom-up bitmap with an (empty) AND mask: the form of an icon entry that every Windows version loads.
fn dib(img: &image::RgbaImage) -> Vec<u8> {
    let (w, h) = img.dimensions();
    let mask_row = w.div_ceil(32) * 4;
    let xor_len = w * h * 4;
    let mask_len = mask_row * h;
    let mut out = Vec::with_capacity(40 + (xor_len + mask_len) as usize);
    out.extend_from_slice(&40u32.to_le_bytes());
    out.extend_from_slice(&(w as i32).to_le_bytes());
    out.extend_from_slice(&((h * 2) as i32).to_le_bytes());
    out.extend_from_slice(&1u16.to_le_bytes());
    out.extend_from_slice(&32u16.to_le_bytes());
    out.extend_from_slice(&0u32.to_le_bytes());
    out.extend_from_slice(&(xor_len + mask_len).to_le_bytes());
    out.extend_from_slice(&[0u8; 16]);
    for y in (0..h).rev() {
        for x in 0..w {
            let p = img.get_pixel(x, y).0;
            out.extend_from_slice(&[p[2], p[1], p[0], p[3]]);
        }
    }
    out.extend(std::iter::repeat_n(0u8, mask_len as usize));
    out
}

/// The icon the operator shipped, if the client folder has one.
pub fn icon_path(client_dir: &Path) -> Option<PathBuf> {
    // built from parts: a path with both kinds of slashes is not a valid icon location for Windows
    let p = ICON_FILE.split('/').fold(client_dir.to_path_buf(), |p, part| p.join(part));
    p.is_file().then_some(p)
}

/// A shortcut name that is a legal file name on Windows (no path parts, no reserved characters).
pub fn file_name_for(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .map(|c| {
            if c.is_control() || "<>:\"/\\|?*".contains(c) {
                ' '
            } else {
                c
            }
        })
        .collect();
    let cleaned = cleaned.split_whitespace().collect::<Vec<_>>().join(" ");
    let cleaned = cleaned.trim_matches('.').trim().to_string();
    if cleaned.is_empty() {
        "OpenThor Patcher".into()
    } else {
        cleaned
    }
}

/// PowerShell script that writes the `.lnk`. Every value comes in through the environment, nothing is pasted into
/// the script, so a name with quotes or `$()` cannot run anything.
pub const SCRIPT: &str = r#"
$ErrorActionPreference = 'Stop'
$desktop = [Environment]::GetFolderPath('Desktop')
# a redirected desktop (Parallels, folder redirection) may point nowhere: fall back to the profile's own
if (-not (Test-Path -LiteralPath $desktop)) { $desktop = Join-Path $env:USERPROFILE 'Desktop' }
New-Item -ItemType Directory -Force -Path $desktop | Out-Null
$lnk = Join-Path $desktop ($env:OTP_LNK_NAME + '.lnk')
$sh = New-Object -ComObject WScript.Shell
$s = $sh.CreateShortcut($lnk)
$s.TargetPath = $env:OTP_LNK_TARGET
$s.WorkingDirectory = $env:OTP_LNK_WORKDIR
$s.Description = $env:OTP_LNK_NAME
if ($env:OTP_LNK_ICON) { $s.IconLocation = $env:OTP_LNK_ICON + ',0' }
$s.Save()
Write-Output $lnk
"#;

/// Creates `<Desktop>\<name>.lnk` for `target` (the patcher), starting in `workdir`, with `icon` if given. Returns the
/// path of the shortcut. Windows only.
pub fn create_desktop_shortcut(
    name: &str,
    target: &Path,
    workdir: &Path,
    icon: Option<&Path>,
) -> Result<PathBuf, String> {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        let out = std::process::Command::new("powershell")
            .args([
                "-NoProfile",
                "-NonInteractive",
                "-ExecutionPolicy",
                "Bypass",
                "-Command",
                SCRIPT,
            ])
            .env("OTP_LNK_NAME", file_name_for(name))
            .env("OTP_LNK_TARGET", target)
            .env("OTP_LNK_WORKDIR", workdir)
            .env(
                "OTP_LNK_ICON",
                icon.map(|p| p.as_os_str().to_owned()).unwrap_or_default(),
            )
            .creation_flags(0x0800_0000) // no console window
            .output()
            .map_err(|e| format!("cannot start PowerShell: {e}"))?;
        if !out.status.success() {
            return Err(String::from_utf8_lossy(&out.stderr).trim().to_string());
        }
        Ok(PathBuf::from(String::from_utf8_lossy(&out.stdout).trim()))
    }
    #[cfg(not(windows))]
    {
        let _ = (name, target, workdir, icon);
        Err("desktop shortcuts are only created on Windows".into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn picture(w: u32, h: u32) -> Vec<u8> {
        let img = image::RgbaImage::from_fn(w, h, |x, y| {
            image::Rgba([
                200,
                (x % 255) as u8,
                (y % 255) as u8,
                if x < 3 { 0 } else { 255 },
            ])
        });
        png(&img).unwrap()
    }

    #[test]
    fn icon_has_the_classic_layout() {
        let ico = ico_from_image(&picture(300, 200)).unwrap();
        assert_eq!(&ico[..6], &[0, 0, 1, 0, 5, 0]);
        let mut seen = Vec::new();
        for i in 0..5 {
            let e = &ico[6 + 16 * i..22 + 16 * i];
            let size = if e[0] == 0 { 256 } else { u32::from(e[0]) };
            let len = u32::from_le_bytes(e[8..12].try_into().unwrap()) as usize;
            let off = u32::from_le_bytes(e[12..16].try_into().unwrap()) as usize;
            let is_png = ico[off..off + 4] == [0x89, b'P', b'N', b'G'];
            assert_eq!(is_png, size == 256, "only the 256 px entry is a PNG");
            assert!(off + len <= ico.len());
            seen.push(size);
        }
        assert_eq!(seen, [16, 24, 32, 48, 256]);
        // a bitmap entry starts with a 40 byte header and holds twice the height (picture + mask)
        let off = u32::from_le_bytes(ico[6 + 12..6 + 16].try_into().unwrap()) as usize;
        assert_eq!(
            u32::from_le_bytes(ico[off..off + 4].try_into().unwrap()),
            40
        );
        assert_eq!(
            i32::from_le_bytes(ico[off + 8..off + 12].try_into().unwrap()),
            32
        );
        // and the whole file reads back as an icon
        assert!(image::load_from_memory_with_format(&ico, image::ImageFormat::Ico).is_ok());
    }

    #[test]
    fn bad_pictures_are_refused() {
        assert!(ico_from_image(b"not a picture").is_err());
        assert!(ico_from_image(&picture(8, 8))
            .unwrap_err()
            .contains("smaller"));
    }

    #[test]
    fn shortcut_names_are_safe_file_names() {
        assert_eq!(file_name_for("BurningRO Patcher"), "BurningRO Patcher");
        assert_eq!(file_name_for("..\\evil/\"x\"?"), "evil x");
        assert_eq!(file_name_for("   "), "OpenThor Patcher");
    }

    #[test]
    fn the_script_takes_values_only_from_the_environment() {
        assert!(SCRIPT.contains("$env:OTP_LNK_TARGET") && SCRIPT.contains("$env:OTP_LNK_ICON"));
        assert!(!SCRIPT.contains("{}"), "nothing is pasted into the script");
    }

    #[cfg(not(windows))]
    #[test]
    fn other_systems_say_so() {
        assert!(
            create_desktop_shortcut("x", Path::new("/a"), Path::new("/"), None)
                .unwrap_err()
                .contains("Windows")
        );
    }
}
