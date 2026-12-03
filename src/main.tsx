import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { convertFileSrc, invoke } from '@tauri-apps/api/core';
import { open, save } from '@tauri-apps/plugin-dialog';
import logo from './logo.svg';
import './style.css';

type Clip = { id: string; path: string; duration: number; start: number; end: number };
type Media = { duration: number; kind: 'video' | 'audio' | 'image' };
const filename = (path: string) => path.split(/[/\\]/).pop() || path;
const strings = {
  hr: { tagline: 'Stvaraj bez ograničenja', create: 'Novi projekt', open: 'Otvori projekt', save: 'Spremi projekt', imports: 'Uvezi video', export: 'Izvezi MP4', exporting: 'Izvoz u tijeku…', success: 'MP4 je spremljen.', timeline: 'Vremenska traka', empty: 'Uvezi videozapis za početak.', inspector: 'Odabrani isječak', start: 'Početak (s)', end: 'Kraj (s)', left: 'Pomakni lijevo', right: 'Pomakni desno', remove: 'Ukloni', split: 'Podijeli na pokazivaču', light: 'Svijetla', dark: 'Tamna', system: 'Sistemska', sequence: 'Reproduciraj od odabira', saved: 'Projekt je spremljen.', confirm: 'Odbaciti nespremljene promjene?', unsupported: 'Podržani su videoisječci s poznatim trajanjem.', invalid: 'Projekt ima neispravne podatke.', home: 'Odaberi novi projekt ili otvori spremljeni projekt.' },
  en: { tagline: 'Create without limits', create: 'New project', open: 'Open project', save: 'Save project', imports: 'Import video', export: 'Export MP4', exporting: 'Exporting…', success: 'MP4 saved.', timeline: 'Timeline', empty: 'Import a video to start.', inspector: 'Selected clip', start: 'Start (s)', end: 'End (s)', left: 'Move left', right: 'Move right', remove: 'Remove', split: 'Split at playhead', light: 'Light', dark: 'Dark', system: 'System', sequence: 'Play from selection', saved: 'Project saved.', confirm: 'Discard unsaved changes?', unsupported: 'Only video clips with known duration are supported.', invalid: 'Invalid project data.', home: 'Create a project or open a saved project.' },
};

function App() {
  const [language, setLanguage] = useState<'hr' | 'en'>(localStorage.language === 'en' ? 'en' : 'hr');
  const [theme, setTheme] = useState(localStorage.theme || 'system');
  const [active, setActive] = useState(false);
  const [clips, setClips] = useState<Clip[]>([]);
  const [selected, setSelected] = useState(0);
  const [projectPath, setProjectPath] = useState<string>();
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState(false);
  const [playing, setPlaying] = useState(false);
  const preview = useRef<HTMLVideoElement>(null);
  const t = strings[language];
  const clip = clips[selected];

  useEffect(() => {
    document.documentElement.lang = language;
    document.documentElement.dataset.theme = theme;
    localStorage.language = language;
    localStorage.theme = theme;
  }, [language, theme]);

  function update(next: Clip[]) {
    setClips(next);
    setDirty(true);
  }

  async function run(task: () => Promise<void>) {
    setBusy(true);
    setMessage('');
    setError(false);
    try { await task(); } catch (reason) {
      setError(true);
      setMessage(String(reason));
    } finally { setBusy(false); }
  }

  function create() {
    if (dirty && !window.confirm(t.confirm)) return;
    setActive(true);
    setClips([]);
    setSelected(0);
    setProjectPath(undefined);
    setDirty(false);
    setPlaying(false);
    setMessage('');
  }

  function select(index: number) {
    setPlaying(false);
    preview.current?.pause();
    setSelected(index);
  }

  async function inspect(path: string) {
    const media = await invoke<Media>('inspect_media', { path });
    if (media.kind !== 'video') throw new Error(t.unsupported);
    return media.duration;
  }

  async function openProject() {
    if (dirty && !window.confirm(t.confirm)) return;
    const path = await open({ filters: [{ name: 'VideoCat', extensions: ['videocat'] }] });
    if (!path) return;
    const project = JSON.parse(await invoke<string>('read_project', { path }));
    if (project?.version !== 1 || !Array.isArray(project.clips) || project.clips.length > 100) throw new Error(t.invalid);
    const next: Clip[] = [];
    for (const value of project.clips) {
      if (typeof value?.path !== 'string' || !Number.isFinite(value.start) || !Number.isFinite(value.end)) throw new Error(t.invalid);
      const duration = await inspect(value.path);
      if (value.start < 0 || value.end > duration + 0.001 || value.end <= value.start) throw new Error(t.invalid);
      next.push({ id: crypto.randomUUID(), path: value.path, start: value.start, end: value.end, duration });
    }
    setClips(next);
    select(0);
    setProjectPath(path);
    setDirty(false);
    setActive(true);
  }

  async function saveProject() {
    const path = projectPath || await save({ defaultPath: 'VideoCat.videocat', filters: [{ name: 'VideoCat', extensions: ['videocat'] }] });
    if (!path) return;
    await invoke('save_project', { path, data: JSON.stringify({ version: 1, clips }, null, 2) });
    setProjectPath(path);
    setDirty(false);
    setMessage(t.saved);
  }

  async function importVideos() {
    const paths = await open({ multiple: true, filters: [{ name: 'Video', extensions: ['mp4', 'mov', 'mkv', 'webm', 'avi', 'wmv', 'mpeg', 'm4v'] }] });
    if (!paths?.length) return;
    if (paths.length + clips.length > 100) throw new Error(t.invalid);
    const next = [...clips];
    const failures: string[] = [];
    for (const path of paths) {
      try {
        const duration = await inspect(path);
        next.push({ id: crypto.randomUUID(), path, duration, start: 0, end: duration });
      } catch (reason) { failures.push(filename(path) + ' — ' + String(reason)); }
    }
    if (next.length > clips.length) {
      update(next);
      select(clips.length);
    }
    if (failures.length) throw new Error(failures.join('\n'));
  }

  async function exportVideo() {
    const path = await save({ defaultPath: 'VideoCat.mp4', filters: [{ name: 'MP4', extensions: ['mp4'] }] });
    if (!path) return;
    setMessage(t.exporting);
    await invoke('export_video', { path, clips });
    setMessage(t.success);
  }

  function move(direction: number) {
    const target = selected + direction;
    if (!clip || target < 0 || target >= clips.length) return;
    const next = [...clips];
    [next[selected], next[target]] = [next[target], next[selected]];
    update(next);
    select(target);
  }

  function trim(field: 'start' | 'end', value: number) {
    if (!clip || !Number.isFinite(value) || value < 0 || value > clip.duration) return;
    const next = { ...clip, [field]: value };
    if (next.end <= next.start) return;
    update(clips.map((item, index) => index === selected ? next : item));
    if (field === 'start' && preview.current) preview.current.currentTime = value;
  }

  function split() {
    const time = preview.current?.currentTime;
    if (!clip || time === undefined || time <= clip.start + 0.04 || time >= clip.end - 0.04 || clips.length >= 100) return;
    update(clips.flatMap((item, index) => index === selected
      ? [{ ...item, end: time }, { ...item, id: crypto.randomUUID(), start: time }]
      : [item]));
    select(selected + 1);
  }

  function advance() {
    const player = preview.current;
    if (!player || !clip) return;
    if (!playing || selected >= clips.length - 1) {
      player.pause();
      setPlaying(false);
      return;
    }
    setSelected(selected + 1);
  }

  function startPreview() {
    const player = preview.current;
    if (!player || !clip) return;
    player.currentTime = clip.start;
    setPlaying(true);
    void player.play().catch(() => setPlaying(false));
  }

  return <main>
    <header>
      <img src={logo} className="logo" alt="" /><strong>VideoCat</strong>
      <div className="settings">
        <select aria-label="Language / Jezik" value={language} onChange={event => setLanguage(event.target.value as 'hr' | 'en')}>
          <option value="hr">Hrvatski</option><option value="en">English</option>
        </select>
        <select aria-label={language === 'hr' ? 'Tema' : 'Theme'} value={theme} onChange={event => setTheme(event.target.value)}>
          <option value="system">{t.system}</option><option value="light">{t.light}</option><option value="dark">{t.dark}</option>
        </select>
      </div>
    </header>
    <nav>
      <button disabled={busy} onClick={create}>{t.create}</button>
      <button disabled={busy} onClick={() => void run(openProject)}>{t.open}</button>
      {active && <>
        <button disabled={busy} onClick={() => void run(saveProject)}>{t.save}</button>
        <button disabled={busy} onClick={() => void run(importVideos)}>{t.imports}</button>
        <button className="primary" disabled={busy || !clips.length} onClick={() => void run(exportVideo)}>{t.export}</button>
      </>}
    </nav>
    {message && <p className={error ? 'message error' : 'message'} role={error ? 'alert' : 'status'}>{message}</p>}
    {!active ? <section className="home">
      <img src={logo} alt="" /><h1>VideoCat</h1><p>{t.tagline}</p><small>{t.home}</small>
    </section> : <>
      <div className="workspace">
        <section className="preview">
          {clip ? <video key={clip.id} ref={preview} controls src={convertFileSrc(clip.path)}
            onLoadedMetadata={event => {
              event.currentTarget.currentTime = clip.start;
              if (playing) void event.currentTarget.play().catch(() => setPlaying(false));
            }}
            onTimeUpdate={event => {
              if (event.currentTarget.currentTime >= clip.end && !event.currentTarget.paused) advance();
            }}
            onEnded={advance}
            onError={() => { setError(true); setMessage(t.unsupported); }}
          /> : <p>{t.empty}</p>}
        </section>
        {clip && <aside>
          <h2>{t.inspector}</h2><p>{filename(clip.path)}</p>
          <label>{t.start}<input disabled={busy} type="number" step="0.01" value={clip.start} onChange={event => trim('start', event.target.valueAsNumber)} /></label>
          <label>{t.end}<input disabled={busy} type="number" step="0.01" value={clip.end} onChange={event => trim('end', event.target.valueAsNumber)} /></label>
          <button disabled={busy} onClick={startPreview}>{t.sequence}</button>
          <button disabled={busy} onClick={split}>{t.split}</button>
          <button disabled={busy || selected === 0} onClick={() => move(-1)}>{t.left}</button>
          <button disabled={busy || selected === clips.length - 1} onClick={() => move(1)}>{t.right}</button>
          <button disabled={busy} onClick={() => {
            update(clips.filter((_, index) => index !== selected));
            select(Math.max(0, Math.min(selected, clips.length - 2)));
          }}>{t.remove}</button>
        </aside>}
      </div>
      <section className="timeline">
        <h2>{t.timeline}</h2>
        <div className="track">{clips.map((item, index) => <button key={item.id} aria-pressed={index === selected} disabled={busy} onClick={() => select(index)} title={filename(item.path)}>
          {filename(item.path)} <small>{(item.end - item.start).toFixed(2)} s</small>
        </button>)}</div>
      </section>
    </>}
  </main>;
}

createRoot(document.getElementById('root')!).render(<App />);
