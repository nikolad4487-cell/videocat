import React, { useEffect, useEffectEvent, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Channel, convertFileSrc, invoke } from '@tauri-apps/api/core';
import { open, save } from '@tauri-apps/plugin-dialog';
import { createHistory, record, redo, undo } from './history';
import { readDrafts, removeDraft, writeDraft, type Draft } from './recovery';
import { createMediaResolver, missingMedia, RelinkCancelled } from './relink';
import { aspectRatios, defaultFormat, dimensions, parseFormat, type VideoFormat } from './video-format';
import { duplicateClip, moveClip, type DropSide } from './timeline';
import { useThumbnails } from './thumbnails';
import logo from './logo.svg';
import './style.css';

type Title = { text: string; fade: boolean };
type Clip = { id: string; path: string; duration: number; kind: 'video' | 'image'; start: number; end: number; title?: Title; dipAfter?: boolean };
type Music = { path: string; volume: number };
type Project = { clips: Clip[]; music?: Music; format?: VideoFormat };
type ExportProgress = { stage: "encoding" | "joining" | "mixing" | "publishing"; completed: number; total: number };
type Media = { duration: number; kind: 'video' | 'audio' | 'image' };
const filename = (path: string) => path.split(/[/\\]/).pop() || path;
const strings = {
  hr: { tagline: 'Stvaraj bez ograničenja', create: 'Novi projekt', open: 'Otvori projekt', save: 'Spremi projekt', undo: 'Poništi', redo: 'Ponovi', imports: 'Uvezi medije', export: 'Izvezi MP4', ratio: 'Omjer', resolution: 'Kvaliteta', exporting: 'Priprema izvoza…', encoding: 'Obrađeni isječci', joining: 'Spajanje isječaka…', mixing: 'Miješanje glazbe…', publishing: 'Spremanje MP4 datoteke…', cancelExport: 'Otkaži izvoz', cancelling: 'Otkazivanje izvoza…', cancelled: 'Izvoz je otkazan.', success: 'MP4 je spremljen.', timeline: 'Vremenska traka', empty: 'Uvezi videozapis ili fotografiju za početak.', inspector: 'Odabrani isječak', title: 'Naslov (do 60 znakova)', fade: 'Postupno pojavljivanje', dip: 'Prijelaz kroz crno do sljedećeg isječka', music: 'Dodaj glazbu', musicVolume: 'Glasnoća glazbe', audioOnly: 'Odaberi zvučnu datoteku.', duration: 'Trajanje fotografije (s)', stop: 'Zaustavi pregled', start: 'Početak (s)', end: 'Kraj (s)', left: 'Pomakni lijevo', duplicate: 'Dupliciraj isječak', right: 'Pomakni desno', remove: 'Ukloni', split: 'Podijeli na pokazivaču', light: 'Svijetla', dark: 'Tamna', system: 'Sistemska', sequence: 'Reproduciraj od odabira', saved: 'Projekt je spremljen.', confirm: 'Odbaciti nespremljene promjene?', drafts: 'Projekti za oporavak', recover: 'Oporavi projekt', discard: 'Odbaci kopiju', confirmDiscard: 'Odbaciti ovu kopiju za oporavak?', untitled: 'Projekt bez naziva', relink: 'Pronađi premještenu datoteku', relinked: 'Datoteke su ponovno povezane. Spremi projekt da zadržiš nove putanje.', mediaMissing: 'Medijska datoteka nedostaje.', recoveryError: 'Kopiju za oporavak nije bilo moguće zapisati. Spremi projekt ručno.', unsupported: 'Pregled ili uvoz ovog medija nije dostupan.', invalid: 'Projekt ima neispravne podatke.', home: 'Odaberi novi projekt ili otvori spremljeni projekt.' },
  en: { tagline: 'Create without limits', create: 'New project', open: 'Open project', save: 'Save project', undo: 'Undo', redo: 'Redo', imports: 'Import media', export: 'Export MP4', ratio: 'Aspect ratio', resolution: 'Quality', exporting: 'Preparing export…', encoding: 'Clips processed', joining: 'Joining clips…', mixing: 'Mixing music…', publishing: 'Saving the MP4 file…', cancelExport: 'Cancel export', cancelling: 'Cancelling export…', cancelled: 'Export cancelled.', success: 'MP4 saved.', timeline: 'Timeline', empty: 'Import a video or photo to start.', inspector: 'Selected clip', title: 'Title (up to 60 characters)', fade: 'Fade in', dip: 'Dip to black before next clip', music: 'Add music', musicVolume: 'Music volume', audioOnly: 'Select an audio file.', duration: 'Photo duration (s)', stop: 'Stop preview', start: 'Start (s)', end: 'End (s)', left: 'Move left', duplicate: 'Duplicate clip', right: 'Move right', remove: 'Remove', split: 'Split at playhead', light: 'Light', dark: 'Dark', system: 'System', sequence: 'Play from selection', saved: 'Project saved.', confirm: 'Discard unsaved changes?', drafts: 'Projects to recover', recover: 'Recover project', discard: 'Discard copy', confirmDiscard: 'Discard this recovery copy?', untitled: 'Untitled project', relink: 'Locate moved media', relinked: 'Media relinked. Save the project to keep the new paths.', mediaMissing: 'The media file is missing.', recoveryError: 'The recovery copy could not be saved. Save the project manually.', unsupported: 'This media cannot be imported or previewed.', invalid: 'Invalid project data.', home: 'Create a project or open a saved project.' },
};

function App() {
  const [language, setLanguage] = useState<'hr' | 'en'>(localStorage.language === 'en' ? 'en' : 'hr');
  const [theme, setTheme] = useState(localStorage.theme || 'system');
  const [active, setActive] = useState(false);
  const [history, setHistory] = useState(() => createHistory<Project>({ clips: [] }));
  const [savedProject, setSavedProject] = useState(history.current);
  const { clips, music, format = defaultFormat } = history.current;
  const { width, height } = dimensions(format);
  const thumbnails = useThumbnails(clips);
  const dirty = savedProject !== history.current;
  const draggingClip = useRef<string | null>(null);
  const [dropTarget, setDropTarget] = useState<{ id: string; side: DropSide }>();
  const [selected, setSelected] = useState(0);
  const [drafts, setDrafts] = useState(() => readDrafts(localStorage));
  const [draftId, setDraftId] = useState<string>();
  const [recoveryError, setRecoveryError] = useState(false);
  const [projectPath, setProjectPath] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<ExportProgress>();
  const [cancelling, setCancelling] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState(false);
  const [clipTime, setClipTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const soundtrack = useRef<HTMLAudioElement>(null);
  const preview = useRef<HTMLVideoElement>(null);
  const t = strings[language];
  const clip = clips[selected];
  const clipDuration = clip ? clip.end - clip.start : 0;
  const fadesIn = selected > 0 && clips[selected - 1]?.dipAfter === true;
  const fadesOut = clip?.dipAfter === true && selected < clips.length - 1;
  const fadeDuration = Math.min(0.3, clipDuration / 2);
  const fadeOutStart = Math.max(0, clipDuration - fadeDuration - 1 / 30);
  const blackOpacity = playing && fadeDuration > 0 ? Math.max(
    fadesIn ? 1 - clipTime / fadeDuration : 0,
    fadesOut ? Math.min(1, (clipTime - fadeOutStart) / fadeDuration) : 0,
    0,
  ) : 0;

  useEffect(() => {
    document.documentElement.lang = language;
    document.documentElement.dataset.theme = theme;
    localStorage.language = language;
    localStorage.theme = theme;
  }, [language, theme]);

  useEffect(() => {
    if (!playing || !clip) return;
    const animated = fadesIn || fadesOut || clip.title?.fade;
    if (clip.kind === 'video' && !animated) return;
    const started = performance.now();
    let animation = 0;
    function frame(now: number) {
      if (!clip) return;
      const elapsed = clip.kind === 'image'
        ? (now - started) / 1000
        : Math.max(0, (preview.current?.currentTime ?? clip.start) - clip.start);
      if (animated) setClipTime(elapsed);
      if (clip.kind === 'image' && elapsed >= clipDuration) {
        setClipTime(0);
        if (selected < clips.length - 1) setSelected(selected + 1);
        else setPlaying(false);
        return;
      }
      animation = window.requestAnimationFrame(frame);
    }
    animation = window.requestAnimationFrame(frame);
    return () => window.cancelAnimationFrame(animation);
  }, [clip, clipDuration, clips.length, fadesIn, fadesOut, playing, selected]);

  useEffect(() => {
    const player = soundtrack.current;
    if (player && music) player.volume = music.volume;
  }, [music]);

  useEffect(() => {
    if (!playing) soundtrack.current?.pause();
  }, [playing]);

  useEffect(() => {
    if (!draftId) return;
    try {
      if (dirty) {
        writeDraft(localStorage, {
          id: draftId,
          source: projectPath,
          updated: Date.now(),
          project: { version: 1, ...history.current },
        });
      } else {
        removeDraft(localStorage, draftId);
      }
      setDrafts(readDrafts(localStorage));
      setRecoveryError(false);
    } catch {
      setRecoveryError(true);
    }
  }, [dirty, draftId, history.current, projectPath]);

  function update(next: Clip[], group?: string) {
    setHistory(current => record(current, { ...current.current, clips: next }, group));
  }

  function changeMusic(next?: Music, group?: string) {
    setHistory(current => record(current, { ...current.current, music: next }, group));
  }

  function changeFormat(candidate: unknown) {
    const next = parseFormat(candidate);
    if (!next || (next.ratio === format.ratio && next.resolution === format.resolution)) return;
    setHistory(current => record(current, { ...current.current, format: next }));
  }

  function resetProject(project: Project) {
    setHistory(createHistory(project));
    setSavedProject(project);
  }

  function endEdit() {
    setHistory(current => current.group === undefined ? current : { ...current, group: undefined });
  }

  function restoreEdit(direction: 'undo' | 'redo') {
    const next = direction === 'undo' ? undo(history) : redo(history);
    if (busy || next === history) return;
    const match = next.current.clips.findIndex(item => item.id === clip?.id);
    const index = match >= 0 ? match : Math.max(0, Math.min(selected, next.current.clips.length - 1));
    const restored = next.current.clips[index];
    const player = preview.current;
    select(index);
    if (player && restored && restored.id === clip?.id && player.readyState >= 1) {
      player.currentTime = restored.start;
    }
    setHistory(next);
  }

  const onShortcut = useEffectEvent((event: KeyboardEvent) => {
    if (!(event.ctrlKey || event.metaKey) || event.altKey || event.isComposing || busy || event.defaultPrevented) return;
    const key = event.key.toLowerCase();
    if (key === 's' && active) {
      event.preventDefault();
      if (!event.repeat) void run(saveProject);
      return;
    }
    const target = event.target;
    if (!active || (target instanceof HTMLElement && (target.isContentEditable ||
        target.matches('input:not([type="checkbox"]), textarea, select')))) return;
    if (key === 'z' || key === 'y') {
      event.preventDefault();
      restoreEdit(key === 'y' || event.shiftKey ? 'redo' : 'undo');
    } else if (key === 'd' && !event.shiftKey && clip) {
      event.preventDefault();
      if (!event.repeat) duplicate();
    }
  });

  useEffect(() => {
    const handle = (event: KeyboardEvent) => onShortcut(event);
    window.addEventListener('keydown', handle);
    return () => window.removeEventListener('keydown', handle);
  }, []);

  async function run(task: () => Promise<void>) {
    setBusy(true);
    setMessage('');
    setError(false);
    try { await task(); } catch (reason) {
      if (reason instanceof RelinkCancelled) return;
      setError(true);
      setMessage(reason === missingMedia ? t.mediaMissing : String(reason));
    } finally { setBusy(false); }
  }

  function discardCurrentDraft() {
    if (draftId) {
      removeDraft(localStorage, draftId);
      setDrafts(readDrafts(localStorage));
    }
  }

  function create() {
    if (dirty && !window.confirm(t.confirm)) return;
    discardCurrentDraft();
    setDraftId(crypto.randomUUID());
    setActive(true);
    resetProject({ clips: [] });
    setSelected(0);
    setProjectPath(undefined);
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
    if (media.kind === 'audio') throw new Error(t.unsupported);
    return { kind: media.kind, duration: media.duration } as const;
  }

  async function decodeProject(project: any): Promise<{ project: Project; relinked: boolean }> {
    if (project?.version !== 1 || !Array.isArray(project.clips) || project.clips.length > 100) throw new Error(t.invalid);
    const savedFormat = parseFormat(project.format);
    if (!savedFormat) throw new Error(t.invalid);
    let relinked = false;
    const resolveMedia = createMediaResolver(
      (path: string) => invoke<Media>('inspect_media', { path }),
      path => open({ title: `${t.relink}: ${path}` }),
    );
    const next: Clip[] = [];
    for (const value of project.clips) {
      if (typeof value?.path !== 'string' || !Number.isFinite(value.start) || !Number.isFinite(value.end)) throw new Error(t.invalid);
      const { path, media } = await resolveMedia(value.path);
      if (media.kind === 'audio' || (value.kind !== undefined && value.kind !== media.kind)) throw new Error(t.invalid);
      relinked ||= path !== value.path;
      const maximum = media.kind === 'image' ? 3600 : media.duration + 0.001;
      if (value.start < 0 || value.end > maximum || value.end <= value.start ||
          (media.kind === 'image' && (value.start !== 0 || value.end < 0.1))) throw new Error(t.invalid);
      const title = value.title;
      if (title !== undefined && (typeof title?.text !== 'string' || title.text.length > 60 ||
          /[\x00-\x1f\x7f-\x9f]/.test(title.text) || typeof title.fade !== 'boolean')) {
        throw new Error(t.invalid);
      }
      if (value.dipAfter !== undefined && typeof value.dipAfter !== 'boolean') throw new Error(t.invalid);
      next.push({ id: crypto.randomUUID(), path, start: value.start, end: value.end, duration: media.duration, kind: media.kind, title, dipAfter: value.dipAfter });
    }
    let savedMusic: Music | undefined;
    if (project.music != null) {
      const { path, volume } = project.music;
      if (typeof path !== 'string' || typeof volume !== 'number' || !Number.isFinite(volume) || volume < 0 || volume > 1) {
        throw new Error(t.invalid);
      }
      const { path: resolvedPath, media } = await resolveMedia(path);
      if (media.kind !== 'audio') throw new Error(t.audioOnly);
      relinked ||= resolvedPath !== path;
      savedMusic = { path: resolvedPath, volume };
    }
    return { project: { clips: next, music: savedMusic, format: savedFormat }, relinked };
  }

  async function openProject() {
    if (dirty && !window.confirm(t.confirm)) return;
    const path = await open({ filters: [{ name: 'VideoCat', extensions: ['videocat'] }] });
    if (!path) return;
    const decoded = await decodeProject(JSON.parse(await invoke<string>('read_project', { path })));
    discardCurrentDraft();
    if (decoded.relinked) {
      setHistory(createHistory(decoded.project));
      setMessage(t.relinked);
    } else {
      resetProject(decoded.project);
    }
    setDraftId(crypto.randomUUID());
    select(0);
    setProjectPath(path);
    setActive(true);
  }

  async function recover(draft: Draft) {
    const decoded = await decodeProject(draft.project);
    setHistory(createHistory(decoded.project));
    if (decoded.relinked) setMessage(t.relinked);
    setDraftId(draft.id);
    select(0);
    setProjectPath(undefined);
    setActive(true);
  }

  function discard(draft: Draft) {
    if (!window.confirm(t.confirmDiscard)) return;
    removeDraft(localStorage, draft.id);
    setDrafts(readDrafts(localStorage));
  }

  async function saveProject() {
    const path = projectPath || await save({ defaultPath: 'VideoCat.videocat', filters: [{ name: 'VideoCat', extensions: ['videocat'] }] });
    if (!path) return;
    await invoke('save_project', { path, data: JSON.stringify({ version: 1, ...history.current }, null, 2) });
    setProjectPath(path);
    setSavedProject(history.current);
    endEdit();
    setMessage(t.saved);
  }

  async function importMedia() {
    const paths = await open({ multiple: true, filters: [{ name: 'Media', extensions: ['mp4', 'mov', 'mkv', 'webm', 'avi', 'wmv', 'mpeg', 'm4v', 'png', 'jpg', 'jpeg', 'bmp'] }] });
    if (!paths?.length) return;
    if (paths.length + clips.length > 100) throw new Error(t.invalid);
    const next = [...clips];
    const failures: string[] = [];
    for (const path of paths) {
      try {
        const media = await inspect(path);
        next.push({ id: crypto.randomUUID(), path, ...media, start: 0, end: media.duration });
      } catch (reason) { failures.push(filename(path) + ' — ' + String(reason)); }
    }
    if (next.length > clips.length) {
      update(next);
      select(clips.length);
    }
    if (failures.length) throw new Error(failures.join('\n'));
  }

  async function importMusic() {
    const path = await open({ filters: [{ name: 'Audio', extensions: ['mp3', 'wav', 'aac', 'flac', 'ogg', 'm4a'] }] });
    if (!path) return;
    const media = await invoke<Media>('inspect_media', { path });
    if (media.kind !== 'audio') throw new Error(t.audioOnly);
    setPlaying(false);
    preview.current?.pause();
    changeMusic({ path, volume: 0.3 });
  }

  async function exportVideo() {
    const path = await save({ defaultPath: 'VideoCat.mp4', filters: [{ name: 'MP4', extensions: ['mp4'] }] });
    if (!path) return;
    setMessage(t.exporting);
    const channel = new Channel<ExportProgress>();
    channel.onmessage = setProgress;
    try {
      const completed = await invoke<boolean>('export_video', { path, clips, music: music ?? null, progress: channel, format });
      setMessage(completed ? t.success : t.cancelled);
    } finally {
      channel.onmessage = () => {};
      setProgress(undefined);
      setCancelling(false);
    }
  }

  async function cancelExport() {
    setCancelling(true);
    try {
      if (!await invoke<boolean>('cancel_export')) setCancelling(false);
    } catch (reason) {
      setCancelling(false);
      setError(true);
      setMessage(String(reason));
    }
  }

  function reorder(sourceId: string, targetId: string, side: DropSide) {
    if (busy) return;
    const moved = moveClip(clips, sourceId, targetId, side);
    if (!moved) return;
    update(moved.clips);
    select(moved.index);
  }

  function move(direction: -1 | 1) {
    const target = clips[selected + direction];
    if (clip && target) reorder(clip.id, target.id, direction < 0 ? 'before' : 'after');
  }

  function duplicate() {
    if (busy) return;
    const copy = duplicateClip(clips, selected, crypto.randomUUID());
    if (!copy) return;
    update(copy.clips);
    select(copy.index);
  }

  function endDrag() {
    draggingClip.current = null;
    setDropTarget(undefined);
  }

  function dropSide(event: React.DragEvent<HTMLButtonElement>): DropSide {
    const bounds = event.currentTarget.getBoundingClientRect();
    return event.clientX < bounds.left + bounds.width / 2 ? 'before' : 'after';
  }

  function trim(field: 'start' | 'end', value: number) {
    if (!clip || !Number.isFinite(value) || value < 0 || value > clip.duration || value === clip[field]) return;
    const next = { ...clip, [field]: value };
    if (next.end <= next.start) return;
    update(clips.map((item, index) => index === selected ? next : item), clip.id + field);
    if (field === 'start' && preview.current) preview.current.currentTime = value;
  }

  function editTitle(title: Title, group?: string) {
    update(clips.map((item, index) => index === selected ? { ...item, title } : item), group);
  }

  function split() {
    const time = preview.current?.currentTime;
    if (!clip || time === undefined || time <= clip.start + 0.04 || time >= clip.end - 0.04 || clips.length >= 100) return;
    update(clips.flatMap((item, index) => index === selected
      ? [{ ...item, end: time, dipAfter: false }, { ...item, id: crypto.randomUUID(), start: time }]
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
    setClipTime(0);
    setSelected(selected + 1);
  }

  function startPreview() {
    const player = preview.current;
    if (!clip) return;
    if (playing) {
      player?.pause();
      setPlaying(false);
      return;
    }
    const audio = soundtrack.current;
    if (audio) {
      const offset = clips.slice(0, selected).reduce((total, item) => total + item.end - item.start, 0);
      if (audio.readyState >= 1 && offset < audio.duration) {
        audio.currentTime = offset;
        void audio.play().catch(() => { setError(true); setMessage(t.unsupported); });
      }
    }
    if (clip.kind === 'image') {
      setClipTime(0);
      setPlaying(true);
      return;
    }
    if (!player) return;
    player.currentTime = clip.start;
    setClipTime(0);
    setPlaying(true);
    void player.play().catch(() => setPlaying(false));
  }

  return <main onBlur={endEdit}>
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
        <button disabled={busy || !history.past.length} title="Ctrl+Z" onClick={() => restoreEdit('undo')}>{t.undo}</button>
        <button disabled={busy || !history.future.length} title="Ctrl+Y / Ctrl+Shift+Z" onClick={() => restoreEdit('redo')}>{t.redo}</button>
        <button disabled={busy} onClick={() => void run(importMedia)}>{t.imports}</button>
        <button disabled={busy} onClick={() => void run(importMusic)}>{t.music}</button>
        <button className="primary" disabled={busy || !clips.length} onClick={() => void run(exportVideo)}>{t.export}</button>
      </>}
    </nav>
    {progress && <div className="export-progress">
      <span role="status">{cancelling ? t.cancelling : progress.stage === 'encoding'
        ? `${t.encoding}: ${progress.completed} / ${progress.total}` : t[progress.stage]}</span>
      {progress.stage === 'encoding' && <progress aria-label={t.encoding} value={progress.completed} max={progress.total} />}
      <button disabled={cancelling || progress.stage === 'publishing'} onClick={() => void cancelExport()}>{t.cancelExport}</button>
    </div>}
    {message && (!progress || error) && <p className={error ? 'message error' : 'message'} role={error ? 'alert' : 'status'}>{message}</p>}
    {recoveryError && <p className="message error" role="alert">{t.recoveryError}</p>}
    {!active ? <section className="home">
      <img src={logo} alt="" /><h1>VideoCat</h1><p>{t.tagline}</p><small>{t.home}</small>
      {drafts.length > 0 && <div className="recovery-list">
        <h2>{t.drafts}</h2>
        {drafts.map(draft => <div className="recovery-row" key={draft.id}>
          <div>
            <strong>{draft.source ? filename(draft.source) : t.untitled}</strong>
            <small>{new Date(draft.updated).toLocaleString(language === 'hr' ? 'hr-HR' : 'en-GB')}</small>
          </div>
          <button disabled={busy} onClick={() => void run(() => recover(draft))}>{t.recover}</button>
          <button disabled={busy} onClick={() => void run(async () => discard(draft))}>{t.discard}</button>
        </div>)}
      </div>}
    </section> : <>
      <div className="format-settings">
        <label>{t.ratio} <select value={format.ratio} disabled={busy}
          onChange={event => changeFormat({ ...format, ratio: event.target.value })}>
          {aspectRatios.map(ratio => <option key={ratio} value={ratio}>{ratio}</option>)}
        </select></label>
        <label>{t.resolution} <select value={format.resolution} disabled={busy}
          onChange={event => changeFormat({ ...format, resolution: Number(event.target.value) })}>
          <option value={720}>HD</option><option value={1080}>Full HD</option>
        </select></label>
        <small>{width} × {height}</small>
      </div>
      {music && <audio ref={soundtrack} preload="metadata" src={convertFileSrc(music.path)} />}
      <div className="workspace">
        <section className="preview">
          {clip ? <div className="preview-frame" key={clip.id} style={{ aspectRatio: width / height, width: `min(100%, ${60 * width / height}vh)` }}>
          {clip.kind === 'image' ? <img className="still" src={convertFileSrc(clip.path)} alt={filename(clip.path)}
            onError={() => { setError(true); setMessage(t.unsupported); }}
          /> : <video ref={preview} controls src={convertFileSrc(clip.path)}
            onLoadedMetadata={event => {
              event.currentTarget.currentTime = clip.start;
              setClipTime(0);
              if (playing) void event.currentTarget.play().catch(() => setPlaying(false));
            }}
            onTimeUpdate={event => {
              if (event.currentTarget.currentTime >= clip.end && !event.currentTarget.paused) advance();
            }}
            onPause={event => {
              const player = event.currentTarget;
              if (!player.ended && player.currentTime < clip.end) setPlaying(false);
            }}
            onEnded={advance}
            onError={() => { setError(true); setMessage(t.unsupported); }}
          />}
          {clip.title?.text.trim() && <div
            className="clip-title"
            style={{ opacity: clip.title.fade && playing ? Math.min(1, clipTime / 0.4) : undefined }}>
            {clip.title.text.trim()}
          </div>}
          {blackOpacity > 0 && <div className="dip-overlay" style={{ opacity: blackOpacity }} />}
          </div> : <p>{t.empty}</p>}
        </section>
        {clip && <aside>
          <h2>{t.inspector}</h2><p>{filename(clip.path)}</p>
          {clip.kind === 'image' ? <label>{t.duration}
            <input disabled={busy} type="number" min="0.1" max="3600" step="0.1" key={clip.id + clip.end}
              defaultValue={clip.end} onBlur={event => {
                const end = event.target.valueAsNumber;
                if (Number.isFinite(end) && end >= 0.1 && end <= 3600 && end !== clip.end) {
                  update(clips.map((item, index) => index === selected ? { ...item, end } : item));
                } else {
                  event.target.value = String(clip.end);
                }
              }} />
          </label> : <>
            <label>{t.start}<input disabled={busy} type="number" step="0.01" value={clip.start} onChange={event => trim('start', event.target.valueAsNumber)} /></label>
            <label>{t.end}<input disabled={busy} type="number" step="0.01" value={clip.end} onChange={event => trim('end', event.target.valueAsNumber)} /></label>
            <button disabled={busy} onClick={split}>{t.split}</button>
          </>}
          <label>{t.title}
            <input disabled={busy} type="text" maxLength={60} value={clip.title?.text ?? ''}
              onChange={event => editTitle({ text: event.target.value.replace(/[\x00-\x1f\x7f-\x9f]/g, ''), fade: clip.title?.fade ?? false }, clip.id + "title")} />
          </label>
          {clip.title?.text.trim() && <label className="title-fade-setting">
            <input type="checkbox" disabled={busy} checked={clip.title.fade}
              onChange={event => editTitle({ text: clip.title!.text, fade: event.target.checked })} />
            {t.fade}
          </label>}
          {selected < clips.length - 1 && <label className="title-fade-setting">
            <input type="checkbox" disabled={busy || playing} checked={clip.dipAfter ?? false}
              onChange={event => {
                const dipAfter = event.target.checked;
                update(clips.map((item, index) => index === selected ? { ...item, dipAfter } : item));
              }} />
            {t.dip}
          </label>}
          <button disabled={busy} onClick={startPreview}>{playing ? t.stop : t.sequence}</button>
          <button disabled={busy || clips.length >= 100} title="Ctrl+D" onClick={duplicate}>{t.duplicate}</button>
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
        <div className="track">{clips.map((item, index) => <button
          key={item.id} aria-pressed={index === selected} disabled={busy} title={filename(item.path)}
          onClick={() => select(index)} draggable={!busy && clips.length > 1}
          data-drop-side={dropTarget?.id === item.id ? dropTarget.side : undefined}
          onDragStart={event => {
            if (busy || clips.length < 2) {
              event.preventDefault();
              return;
            }
            draggingClip.current = item.id;
            event.dataTransfer.effectAllowed = 'move';
            event.dataTransfer.setData('application/x-videocat-clip', item.id);
          }}
          onDragOver={event => {
            if (busy || !draggingClip.current || draggingClip.current === item.id) return;
            event.preventDefault();
            event.dataTransfer.dropEffect = 'move';
            const side = dropSide(event);
            setDropTarget(current => current?.id === item.id && current.side === side ? current : { id: item.id, side });
          }}
          onDragLeave={event => {
            if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return;
            setDropTarget(current => current?.id === item.id ? undefined : current);
          }}
          onDrop={event => {
            const source = draggingClip.current;
            if (busy || !source) return;
            event.preventDefault();
            const side = dropSide(event);
            endDrag();
            reorder(source, item.id, side);
          }}
          onDragEnd={endDrag}>
          {thumbnails[item.path] && <img className="track-thumbnail" src={thumbnails[item.path]} alt="" draggable={false} />}
          <span className="track-clip-details">{filename(item.path)} <small>{(item.end - item.start).toFixed(2)} s</small></span>
        </button>)}</div>
        {music && <div className="music-track">
          <span>{filename(music.path)}</span>
          <label>{t.musicVolume} <input disabled={busy} type="range" min="0" max="1" step="0.05" value={music.volume}
            onChange={event => {
              changeMusic({ ...music, volume: event.target.valueAsNumber }, 'volume');
            }} /></label>
          <button disabled={busy} onClick={() => changeMusic()}>{t.remove}</button>
        </div>}
      </section>
    </>}
  </main>;
}

createRoot(document.getElementById('root')!).render(<App />);
