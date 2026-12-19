import {diagnostic} from "./diagnostics";
import { useEffect, useRef, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";

import { listen } from "@tauri-apps/api/event";
import {steadyAnchor} from "./musicPositionAnchor";
import {progressState} from "./musicProgressState";

export type Media = {
  source: string; title: string; artist: string; album: string;
  position: number | null; duration: number | null; playing: boolean; playbackKnown: boolean;
  trackId: string | null; estimated?: boolean;
  updatedAt?: number;
  canSeek: boolean; canToggle: boolean; canPrevious: boolean; canNext: boolean;
};
export function musicTrackKey(media:Media) {
  return JSON.stringify([media.source,media.title,media.artist,media.album]);
}
export function sourceLabel(source: string) {
  if (/cloudmusic|netease/i.test(source)) return "网易云音乐";
  if (/qqmusic|^qq-window$/i.test(source)) return "QQ 音乐";
  if (/msedge/i.test(source)) return "Microsoft Edge";
  if (/chrome/i.test(source)) return "Google Chrome";
  if (/firefox/i.test(source)) return "Firefox";
  return source;
}
export function useMedia() {
  const [preference, setPreferenceValue] = useState(() => {
    try { const value = localStorage.getItem("island-music-source"); return value === "netease" || value === "qq" || value?.startsWith("session:") ? value : "auto"; }
    catch { return "auto"; }
  });
  const [status, setStatus] = useState("connecting");
  const [sessions, setSessions] = useState<string[]>([]);
  const previous = useRef<string | null>(null);
  const anchor = useRef<{media: Media; at: number} | null>(null);
  const seekGeneration=useRef(0);
  const seekInFlight=useRef(false);
  const setPreference = (value: string) => {
    if (!["auto", "netease", "qq"].includes(value) && !value.startsWith("session:")) return;
    try { localStorage.setItem("island-music-source", value); } catch { /* Keep the current selection usable. */ }
    previous.current = null;
    seekGeneration.current++;
    seekInFlight.current=false;
    anchor.current = null;
    setMedia(null);
    setStatus("connecting");
    setPreferenceValue(value);
    setError("");
    try { localStorage.setItem("island-music-error",""); } catch { /* Settings remain usable without storage. */ }
  };
  const [media, setMedia] = useState<Media | null>(null);
  const [error, setError] = useState(() => {
    try { return localStorage.getItem("island-music-error") ?? ""; } catch { return ""; }
  });
  useEffect(()=>{
    const sync=(event:StorageEvent)=>{
      if(event.key==="island-music-source") setPreference(event.newValue ?? "auto");
      if(event.key==="island-music-error") setError(event.newValue ?? "");
    };
    window.addEventListener("storage",sync);
    return ()=>window.removeEventListener("storage",sync);
  },[]);
  const [revision, refresh] = useState(0);
  useEffect(() => {
    if (!isTauri()) return;
    let disposed = false, timeout = 0, reading = false, queued = false;
    const schedule = (delay: number) => {
      clearTimeout(timeout);
      timeout = window.setTimeout(poll, delay);
    };
    async function poll() {
      if (disposed || reading) return;
      reading = true;
      const generation=seekGeneration.current;
      try {
        const result = await invoke<{media: Media | null; status: string; sessions: string[]}>("media_state", {preference, previous: previous.current});
        if (!disposed && generation===seekGeneration.current && !seekInFlight.current) {
          const next = result.media;
          if(next) next.updatedAt=Date.now();
          setSessions(result.sessions);
          const old = anchor.current;
          if (next) {
            const same = old && old.media.source === next.source && old.media.title === next.title && old.media.artist === next.artist;
            if (next.position === null && next.playbackKnown) {
              next.position = same ? (old.media.position ?? 0) + (old.media.playing ? (performance.now() - old.at) / 1000 : 0) : 0;
              next.estimated = true;
              next.canSeek = false;
            }
            if(old && next.position!==null && old.media.position!==null && !next.estimated && !old.media.estimated) {
              const kept=steadyAnchor(progressState(old.media),progressState(next));
              next.position=kept.positionMs/1000;
              next.updatedAt=kept.updatedAt;
            }
            anchor.current = {media: next, at: performance.now()-(Date.now()-(next.updatedAt ?? Date.now()))};
          } else anchor.current = null;
          setMedia(next);
          setStatus(previous=>{if(previous!==result.status)diagnostic(result.status==="read_error"?"media_error":"media_connection");return result.status;});
          previous.current = result.media?.source ?? null;
        }
      } catch {
        if (!disposed) setStatus("read_error");
      } finally {
        reading = false;
        if (!disposed) schedule(queued ? 80 : 2500);
        queued = false;
      }
    }
    const subscription = listen("island-media-change", () => {
      if (disposed) return;
      if (reading) queued = true;
      else schedule(80);
    });
    void subscription.catch(() => {});
    void poll();
    return () => {
      disposed = true;
      clearTimeout(timeout);
      void subscription.then(unlisten => unlisten(), () => {});
    };
  }, [revision, preference]);
  useEffect(() => {
    const timer = window.setInterval(() => {
      const current = anchor.current;
      if (!current || !current.media.playing || current.media.position === null) return;
      const position = current.media.position + (performance.now() - current.at) / 1000;
      setMedia({...current.media, updatedAt:Date.now(), position: current.media.duration === null ? position : Math.min(position, current.media.duration)});
    }, 250);
    return () => clearInterval(timer);
  }, []);
  const control = async (action: "toggle" | "previous" | "next" | "seek", seconds?: number) => {
    if (!media) return;
    if(action==="seek" && (!media.canSeek || media.estimated || seconds===undefined || !Number.isFinite(seconds))) return;
    const generation=++seekGeneration.current;
    seekInFlight.current=action==="seek";
    const before=anchor.current;
    if(action==="seek" && seconds!==undefined) {
      const position=Math.max(0,media.duration===null ? seconds : Math.min(seconds,media.duration));
      const optimistic={...media,position,updatedAt:Date.now()};
      anchor.current={media:optimistic,at:performance.now()};
      setMedia(optimistic);
    }
    try {
      if (!await invoke<boolean>("media_control", {source:media.source,action,seconds,expectedTrack:action==="seek"?musicTrackKey(media):null})) throw new Error();
      if(generation!==seekGeneration.current) return;
      diagnostic("media_ok");
      setError("");
      try { localStorage.setItem("island-music-error",""); } catch { /* Local feedback still works. */ }
    } catch {
      if(generation!==seekGeneration.current) return;
      if(action==="seek" && before) {
        anchor.current=before;
        setMedia(before.media);
      }
      diagnostic("media_error");
      const message="当前播放器无法执行此操作";
      setError(message);
      try { localStorage.setItem("island-music-error",message); } catch { /* Local feedback still works. */ }
    } finally {
      if(generation===seekGeneration.current) {
        seekGeneration.current++;
        seekInFlight.current=false;
        refresh(value=>value+1);
      }
    }
  };
  return {media, control, error, preference, setPreference, status, sessions, refresh: () => refresh(value => value + 1)};
}
function sameCover(a: ArrayBuffer, b: ArrayBuffer) {
  if (a.byteLength !== b.byteLength) return false;
  const next = new Uint8Array(b);
  return new Uint8Array(a).every((value,index) => value === next[index]);
}

export function useCover(media: Media | null) {
  const [cover, setCover] = useState("");
  const source = media?.source, title = media?.title, album = media?.album, artist = media?.artist;
  useEffect(() => {
    setCover("");
    if (!source || source.endsWith("-window") || !isTauri()) return;
    let active = true, url = "", retry = 0, last: ArrayBuffer | undefined;
    const started = performance.now();
    const read = async () => {
      try {
        const bytes = await invoke<ArrayBuffer>("media_cover",{source,title,artist,album});
        if (active && bytes.byteLength && (!last || !sameCover(last, bytes))) {
          last = bytes;
          const previous = url;
          url = URL.createObjectURL(new Blob([bytes]));
          setCover(url);
          if (previous) URL.revokeObjectURL(previous);
        }
      } catch { /* Keep the current cover and retry while it is missing or settling. */ }
      if (active && (!last || performance.now() - started < 5000)) retry = window.setTimeout(read, 1000);
    };
    void read();
    return () => { active = false; clearTimeout(retry); if (url) URL.revokeObjectURL(url); };
  }, [source,title,album,artist]);
  return cover;
}
