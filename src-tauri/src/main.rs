#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::{
    fs,
    io::{Read, Seek, SeekFrom},
    path::{Path, PathBuf},
    process::{Command, Output, Stdio},
    sync::{atomic::{AtomicU8, Ordering}, Arc, Mutex},
    thread,
    time::Duration,
};
use serde::{Deserialize, Serialize};
use tauri::{ipc::Channel, AppHandle, Manager, State};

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
        let file = fs::canonicalize(&path).map_err(|error| {
            if error.kind() == std::io::ErrorKind::NotFound {
                "VIDEOCAT_MEDIA_NOT_FOUND".to_owned()
            } else {
                error.to_string()
            }
        })?;
        let (media, _) = probe(&app, &file)?;
        app.asset_protocol_scope().allow_file(&path).map_err(|error| error.to_string())?;
        Ok(media)
    }).await.map_err(|error| error.to_string())?
}

#[tauri::command]
async fn read_thumbnail(app: AppHandle, path: String) -> Result<Vec<u8>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        if !app.asset_protocol_scope().is_allowed(&path) {
            return Err("Thumbnail source has not been opened".into());
        }
        let file = fs::canonicalize(&path).map_err(|error| error.to_string())?;
        let output = result(command(&app, "ffmpeg")
            .args(["-nostdin", "-v", "error", "-protocol_whitelist", "file"])
            .arg("-i").arg(file)
            .args(["-map", "0:V:0", "-an", "-frames:v", "1",
                "-vf", "scale=144:80:force_original_aspect_ratio=decrease:force_divisible_by=2,pad=144:80:(ow-iw)/2:(oh-ih)/2,setsar=1",
                "-c:v", "mjpeg", "-threads", "1", "-f", "image2pipe", "pipe:1"])
            .output())?;
        if output.stdout.is_empty() || output.stdout.len() > 32768 {
            return Err("Thumbnail image is empty or too large".into());
        }
        Ok(output.stdout)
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

#[derive(Clone, Copy, Deserialize)]
enum AspectRatio {
    #[serde(rename = "16:9")]
    Landscape,
    #[serde(rename = "9:16")]
    Portrait,
    #[serde(rename = "1:1")]
    Square,
}

#[derive(Deserialize)]
struct VideoFormat {
    ratio: AspectRatio,
    resolution: u32,
}

impl VideoFormat {
    fn dimensions(&self) -> Result<(u32, u32), String> {
        let short = self.resolution;
        if !matches!(short, 720 | 1080) {
            return Err("Select HD or Full HD export quality".into());
        }
        let long = short * 16 / 9;
        Ok(match self.ratio {
            AspectRatio::Landscape => (long, short),
            AspectRatio::Portrait => (short, long),
            AspectRatio::Square => (short, short),
        })
    }
}

#[derive(Deserialize)]
struct Title {
    text: String,
    fade: bool,
}

fn clip_filter(title: Option<&Title>, directory: &Path, width: u32, height: u32) -> Result<String, String> {
    let frame = format!("scale={width}:{height}:force_original_aspect_ratio=decrease:force_divisible_by=2,pad={width}:{height}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30");
    let Some(title) = title.filter(|title| !title.text.trim().is_empty()) else {
        return Ok(frame);
    };
    if title.text.chars().count() > 60 || title.text.chars().any(char::is_control) {
        return Err("The title must be a single line of up to 60 characters".into());
    }
    let font = if cfg!(windows) {
        let windows = std::env::var_os("WINDIR").ok_or("Windows font directory not found")?;
        PathBuf::from(windows).join("Fonts").join("arial.ttf")
    } else {
        PathBuf::from("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf")
    };
    let font_copy = directory.join("title-font.ttf");
    if !font_copy.exists() {
        fs::copy(font, &font_copy).map_err(|error| format!("Title font: {error}"))?;
    }
    fs::write(directory.join("title.txt"), title.text.trim()).map_err(|error| error.to_string())?;
    let opacity = if title.fade { ":alpha='min(1,t/0.4)'" } else { "" };
    let font_size = (width * 44 + 960) / 1920;
    let border = ((width * 3 + 960) / 1920).max(1);
    Ok(format!("{frame},drawtext=fontfile=title-font.ttf:textfile=title.txt:expansion=none:fontsize={font_size}:fontcolor=white:borderw={border}:bordercolor=black:x=(w-text_w)/2:y=h*0.08{opacity}"))
}

#[derive(Deserialize)]
struct Clip {
    path: String,
    start: f64,
    end: f64,
    title: Option<Title>,
    #[serde(default)]
    #[serde(rename = "dipAfter")]
    dip_after: bool,
}

#[derive(Deserialize)]
struct Music {
    path: String,
    volume: f64,
}

const EXPORT_RUNNING: u8 = 0;
const EXPORT_CANCELLED: u8 = 1;
const EXPORT_PUBLISHING: u8 = 2;

#[derive(Default)]
struct ExportState(Mutex<Option<Arc<AtomicU8>>>);

#[derive(Serialize)]
struct ExportProgress {
    stage: &'static str,
    completed: usize,
    total: usize,
}

#[tauri::command]
fn cancel_export(state: State<'_, ExportState>) -> Result<bool, String> {
    let active = state.0.lock().map_err(|error| error.to_string())?;
    Ok(active.as_ref().is_some_and(|job| {
        job.compare_exchange(EXPORT_RUNNING, EXPORT_CANCELLED, Ordering::SeqCst, Ordering::SeqCst).is_ok()
    }))
}

fn run_encoder(command: &mut Command, job: &AtomicU8) -> Result<(), String> {
    if job.load(Ordering::SeqCst) == EXPORT_CANCELLED {
        return Err("Export cancelled".into());
    }
    let mut log = tempfile::tempfile().map_err(|error| error.to_string())?;
    let log_output = log.try_clone().map_err(|error| error.to_string())?;
    let mut child = command.stdout(Stdio::null()).stderr(log_output).spawn().map_err(|error| error.to_string())?;
    loop {
        if job.load(Ordering::SeqCst) == EXPORT_CANCELLED {
            let _ = child.kill();
            let _ = child.wait();
            return Err("Export cancelled".into());
        }
        match child.try_wait() {
            Ok(Some(status)) if status.success() => return Ok(()),
            Ok(Some(status)) => {
                let mut bytes = Vec::new();
                log.seek(SeekFrom::Start(0)).map_err(|error| error.to_string())?;
                log.take(16384).read_to_end(&mut bytes).map_err(|error| error.to_string())?;
                let details = String::from_utf8_lossy(&bytes);
                return Err(format!("FFmpeg {status}: {}", details.trim()));
            }
            Ok(None) => thread::sleep(Duration::from_millis(50)),
            Err(error) => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(error.to_string());
            }
        }
    }
}

#[tauri::command]
async fn export_video(
    app: AppHandle,
    state: State<'_, ExportState>,
    clips: Vec<Clip>,
    music: Option<Music>,
    path: String,
    progress: Channel<ExportProgress>,
    format: VideoFormat,
) -> Result<bool, String> {
    let (width, height) = format.dimensions()?;
    let job = Arc::new(AtomicU8::new(EXPORT_RUNNING));
    {
        let mut active = state.0.lock().map_err(|error| error.to_string())?;
        if active.is_some() {
            return Err("An export is already running".into());
        }
        *active = Some(job.clone());
    }
    let worker_job = job.clone();
    let result = tauri::async_runtime::spawn_blocking(move || {
        let total = clips.len();
        let report = |stage, completed| {
            let _ = progress.send(ExportProgress { stage, completed, total });
        };
        report("encoding", 0);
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
            if worker_job.load(Ordering::SeqCst) == EXPORT_CANCELLED {
                return Err("Export cancelled".into());
            }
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
            let mut filter = clip_filter(clip.title.as_ref(), temp.path(), width, height)?;
            let duration = clip.end - clip.start;
            let fade_duration = (duration / 2.0).min(0.3);
            if index > 0 && clips[index - 1].dip_after {
                filter.push_str(&format!(",fade=t=in:st=0:d={fade_duration:.6}"));
            }
            if clip.dip_after && index + 1 < clips.len() {
                let fade_start = (duration - fade_duration - 1.0 / 30.0).max(0.0);
                filter.push_str(&format!(",fade=t=out:st={fade_start:.6}:d={fade_duration:.6}"));
            }
            run_encoder(encoder.arg("-i").arg(input)
                .args(["-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo"])
                .arg("-t").arg((clip.end - clip.start).to_string())
                .args(["-map","0:v:0","-map",audio_stream,"-af","apad","-c:a","aac","-ac","2","-ar","48000","-vf",&filter, "-c:v","libx264","-preset","veryfast","-pix_fmt","yuv420p"])
                .arg(&segment), &worker_job)?;
            report("encoding", index + 1);
            list.push_str(&format!("file '{segment}'\n"));
        }
        fs::write(temp.path().join("segments.txt"), list).map_err(|error| error.to_string())?;
        report("joining", total);
        run_encoder(command(&app, "ffmpeg").current_dir(temp.path())
            .args(["-nostdin","-v","error","-f","concat","-i","segments.txt","-c","copy","-movflags","+faststart","sequence.mp4"]), &worker_job)?;
        let output = if let Some((track, volume)) = soundtrack {
            let filter = format!("[1:a:0]volume={volume}[music];[0:a:0][music]amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.95:level=0:latency=1[audio]");
            report("mixing", total);
            run_encoder(command(&app, "ffmpeg").current_dir(temp.path())
                .args(["-nostdin", "-v", "error", "-i", "sequence.mp4", "-protocol_whitelist", "file", "-i"])
                .arg(track)
                .args(["-filter_complex", &filter, "-map", "0:v:0", "-map", "[audio]", "-c:v", "copy", "-c:a", "aac", "-movflags", "+faststart", "output.mp4"]), &worker_job)?;
            "output.mp4"
        } else {
            "sequence.mp4"
        };
        worker_job.compare_exchange(EXPORT_RUNNING, EXPORT_PUBLISHING, Ordering::SeqCst, Ordering::SeqCst)
            .map_err(|_| "Export cancelled".to_owned())?;
        report("publishing", total);
        fs::rename(temp.path().join(output), destination).map_err(|error| error.to_string())
    }).await;
    let cancelled = {
        let mut active = state.0.lock().map_err(|error| error.to_string())?;
        let cancelled = job.load(Ordering::SeqCst) == EXPORT_CANCELLED;
        *active = None;
        cancelled
    };
    let result = result.map_err(|error| error.to_string())?;
    if cancelled { Ok(false) } else { result.map(|()| true) }
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(ExportState::default())
        .invoke_handler(tauri::generate_handler![inspect_media, read_thumbnail, read_project, save_project, export_video, cancel_export])
        .run(tauri::generate_context!())
        .expect("VideoCat failed to start");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_export_dimensions() {
        assert_eq!(VideoFormat { ratio: AspectRatio::Landscape, resolution: 720 }.dimensions().unwrap(), (1280, 720));
        assert_eq!(VideoFormat { ratio: AspectRatio::Portrait, resolution: 1080 }.dimensions().unwrap(), (1080, 1920));
        assert_eq!(VideoFormat { ratio: AspectRatio::Square, resolution: 1080 }.dimensions().unwrap(), (1080, 1080));
        assert!(VideoFormat { ratio: AspectRatio::Portrait, resolution: 721 }.dimensions().is_err());
    }

    #[test]
    fn cancelled_job_does_not_start_a_process() {
        let job = AtomicU8::new(EXPORT_CANCELLED);
        let mut command = Command::new("videocat-nonexistent-encoder");
        assert_eq!(run_encoder(&mut command, &job).unwrap_err(), "Export cancelled");
    }

    #[test]
    fn reports_encoder_failure() {
        let job = AtomicU8::new(EXPORT_RUNNING);
        let mut command = Command::new(std::env::current_exe().unwrap());
        command.arg("--videocat-unknown-option");
        let error = run_encoder(&mut command, &job).unwrap_err();
        assert!(error.contains("videocat-unknown-option"), "{error}");
    }
}
