#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::{fs, path::{Path, PathBuf}, process::{Command, Output}};
use serde::{Deserialize, Serialize};
use tauri::{Manager, AppHandle};

fn command(app: &AppHandle, tool: &str) -> Command {
    let executable = if cfg!(windows) { format!("{tool}.exe") } else { tool.into() };
    let bundled = app.path().resource_dir().ok().map(|dir| dir.join("media-tools").join(&executable));
    let mut command = Command::new(bundled.filter(|path| path.is_file()).unwrap_or_else(|| PathBuf::from(executable)));
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000);
    }
    command
}

fn result(output: std::io::Result<Output>) -> Result<Output, String> {
    let output = output.map_err(|error| error.to_string())?;
    if output.status.success() {
        Ok(output)
    } else {
        Err(String::from_utf8_lossy(&output.stderr).trim().to_owned())
    }
}

#[derive(Serialize)]
struct Media {
    duration: f64,
    kind: &'static str,
}

fn probe(app: &AppHandle, file: &Path) -> Result<(Media, bool), String> {
    let output = result(command(app, "ffprobe")
        .args(["-v", "error", "-protocol_whitelist", "file", "-show_format", "-show_streams", "-of", "json"])
        .arg(file).output())?;
    let value: serde_json::Value = serde_json::from_slice(&output.stdout).map_err(|error| error.to_string())?;
    let streams = value["streams"].as_array().ok_or("No media streams found")?;
    let video = streams.iter().any(|stream| stream["codec_type"] == "video" && stream["disposition"]["attached_pic"] != 1);
    let audio = streams.iter().any(|stream| stream["codec_type"] == "audio");
    let still = matches!(value["format"]["format_name"].as_str(), Some("png_pipe" | "jpeg_pipe" | "bmp_pipe"));
    let duration = value["format"]["duration"].as_str()
        .and_then(|seconds| seconds.parse::<f64>().ok())
        .filter(|seconds| seconds.is_finite() && *seconds > 0.0);
    let media = match (video, audio, still, duration) {
        (true, false, true, _) => Media { duration: 5.0, kind: "image" },
        (true, _, false, Some(duration)) => Media { duration, kind: "video" },
        (false, true, _, Some(duration)) => Media { duration, kind: "audio" },
        _ => return Err("Unsupported media or invalid duration".into()),
    };
    Ok((media, audio))
}

#[tauri::command]
async fn inspect_media(app: AppHandle, path: String) -> Result<Media, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let file = fs::canonicalize(&path).map_err(|error| error.to_string())?;
        let (media, _) = probe(&app, &file)?;
        app.asset_protocol_scope().allow_file(&path).map_err(|error| error.to_string())?;
        Ok(media)
    }).await.map_err(|error| error.to_string())?
}

fn project_path(path: &str) -> Result<&Path, String> {
    let path = Path::new(path);
    if path.extension().and_then(|extension| extension.to_str()) != Some("videocat") {
        return Err("Project files must use the .videocat extension".into());
    }
    Ok(path)
}

#[tauri::command]
fn read_project(path: String) -> Result<String, String> {
    let path = project_path(&path)?;
    if fs::metadata(path).map_err(|error| error.to_string())?.len() > 16 * 1024 * 1024 {
        return Err("Project file is too large".into());
    }
    fs::read_to_string(path).map_err(|error| error.to_string())
}

#[tauri::command]
fn save_project(path: String, data: String) -> Result<(), String> {
    let path = project_path(&path)?;
    let temp = path.with_extension("videocat.tmp");
    fs::write(&temp, data).map_err(|error| error.to_string())?;
    fs::rename(&temp, path).map_err(|error| error.to_string())
}

#[derive(Deserialize)]
struct Clip {
    path: String,
    start: f64,
    end: f64,
}

#[derive(Deserialize)]
struct Music {
    path: String,
    volume: f64,
}

#[tauri::command]
async fn export_video(app: AppHandle, clips: Vec<Clip>, music: Option<Music>, path: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        if clips.is_empty() || clips.len() > 100 || Path::new(&path).extension().and_then(|ext| ext.to_str()) != Some("mp4") {
            return Err("Select 1–100 clips and an MP4 destination".into());
        }
        let destination = PathBuf::from(path);
        let parent = destination.parent().ok_or("Invalid output path")?.canonicalize().map_err(|error| error.to_string())?;
        let destination = parent.join(destination.file_name().ok_or("Invalid output filename")?);
        for clip in &clips {
            if fs::canonicalize(&clip.path).ok().as_ref() == Some(&destination) {
                return Err("Select an output different from the source".into());
            }
        }
        let soundtrack = if let Some(music) = music {
            let input = fs::canonicalize(music.path).map_err(|error| error.to_string())?;
            if input == destination || !music.volume.is_finite() || !(0.0..=1.0).contains(&music.volume) {
                return Err("Invalid soundtrack or volume".into());
            }
            if probe(&app, &input)?.0.kind != "audio" {
                return Err("The soundtrack must be an audio file".into());
            }
            Some((input, music.volume))
        } else {
            None
        };
        let temp = tempfile::Builder::new().prefix("videocat-").tempdir_in(parent).map_err(|error| error.to_string())?;
        let mut list = String::new();
        for (index, clip) in clips.iter().enumerate() {
            if !clip.start.is_finite() || !clip.end.is_finite() || clip.start < 0.0 || clip.end <= clip.start {
                return Err("Invalid trim range".into());
            }
            let input = fs::canonicalize(&clip.path).map_err(|error| error.to_string())?;
            let segment = format!("segment-{index}.mp4");
            let (media, has_audio) = probe(&app, &input)?;
            let mut encoder = command(&app, "ffmpeg");
            encoder.current_dir(temp.path()).args(["-nostdin", "-v", "error", "-protocol_whitelist", "file"]);
            match media.kind {
                "image" if clip.start == 0.0 && clip.end <= 3600.0 => {
                    encoder.args(["-f", "image2", "-pattern_type", "none", "-loop", "1", "-framerate", "30"]);
                }
                "video" if clip.end <= media.duration + 0.001 => {
                    encoder.arg("-ss").arg(clip.start.to_string());
                }
                _ => return Err("Invalid media or clip duration".into()),
            }
            let audio_stream = if has_audio { "0:a:0" } else { "1:a:0" };
            result(encoder.arg("-i").arg(input)
                .args(["-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo"])
                .arg("-t").arg((clip.end - clip.start).to_string())
                .args(["-map","0:v:0","-map",audio_stream,"-af","apad","-c:a","aac","-ac","2","-ar","48000","-vf","scale=1920:1080:force_original_aspect_ratio=decrease:force_divisible_by=2,pad=1920:1080:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30", "-c:v","libx264","-preset","veryfast","-pix_fmt","yuv420p"])
                .arg(&segment).output())?;
            list.push_str(&format!("file '{segment}'\n"));
        }
        fs::write(temp.path().join("segments.txt"), list).map_err(|error| error.to_string())?;
        result(command(&app, "ffmpeg").current_dir(temp.path())
            .args(["-nostdin","-v","error","-f","concat","-i","segments.txt","-c","copy","-movflags","+faststart","sequence.mp4"]).output())?;
        let output = if let Some((track, volume)) = soundtrack {
            let filter = format!("[1:a:0]volume={volume}[music];[0:a:0][music]amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.95:level=0:latency=1[audio]");
            result(command(&app, "ffmpeg").current_dir(temp.path())
                .args(["-nostdin", "-v", "error", "-i", "sequence.mp4", "-protocol_whitelist", "file", "-i"])
                .arg(track)
                .args(["-filter_complex", &filter, "-map", "0:v:0", "-map", "[audio]", "-c:v", "copy", "-c:a", "aac", "-movflags", "+faststart", "output.mp4"])
                .output())?;
            "output.mp4"
        } else {
            "sequence.mp4"
        };
        fs::rename(temp.path().join(output), destination).map_err(|error| error.to_string())
    }).await.map_err(|error| error.to_string())?
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![inspect_media, read_project, save_project, export_video])
        .run(tauri::generate_context!())
        .expect("VideoCat failed to start");
}
