// One small interface over the YouTube IFrame Player API and the Vimeo Player SDK.
// Both players keep their own standard controls. Nothing is drawn over them.

export type VideoSource = {
  provider: "YOUTUBE" | "VIMEO" | "FAKE";
  videoRef: string;
  startSec: number;
  title: string;
  durationSec: number | null;
};

export type VideoEvents = {
  onPlay?: () => void;
  onPause?: () => void;
  onEnded?: () => void;
  onRateChange?: (rate: number) => void;
  /** null clears an earlier error. */
  onError?: (message: string | null) => void;
};

export interface VideoController {
  play(): void;
  pause(): void;
  seekTo(sec: number): void;
  getCurrentTime(): Promise<number>;
  /** Length of the video in seconds. 0 until the player knows it. */
  getDuration(): Promise<number>;
  setRate(rate: number): void;
  destroy(): void;
}

let youTubeApi: Promise<typeof YT> | null = null;

function loadYouTubeApi(): Promise<typeof YT> {
  youTubeApi ??= new Promise((resolve, reject) => {
    if (window.YT?.Player) return resolve(window.YT);
    const w = window as unknown as { onYouTubeIframeAPIReady?: () => void };
    const previous = w.onYouTubeIframeAPIReady;
    w.onYouTubeIframeAPIReady = () => {
      previous?.();
      resolve(window.YT);
    };
    const fail = () => {
      youTubeApi = null;
      reject(new Error("The YouTube player did not load. Check your connection and reload."));
    };
    const script = document.createElement("script");
    script.src = "https://www.youtube.com/iframe_api";
    script.async = true;
    script.onerror = fail;
    // The script can load without ever calling back (a blocker, a broken response).
    window.setTimeout(() => {
      if (!window.YT?.Player) fail();
    }, 20_000);
    document.head.appendChild(script);
  });
  return youTubeApi;
}

async function createYouTube(
  mount: HTMLElement,
  source: VideoSource,
  events: VideoEvents,
): Promise<VideoController> {
  const api = await loadYouTubeApi();
  // YouTube replaces this element with its iframe, so it must not be a React-managed node.
  const target = document.createElement("div");
  mount.appendChild(target);
  return new Promise((resolve) => {
    const player = new api.Player(target, {
      width: "100%",
      height: "100%",
      videoId: source.videoRef,
      host: "https://www.youtube-nocookie.com",
      playerVars: {
        start: Math.floor(source.startSec),
        rel: 0,
        playsinline: 1,
        origin: window.location.origin,
      },
      events: {
        onReady: () => {
          const frame = player.getIframe();
          frame.title = source.title;
          frame.style.width = "100%";
          frame.style.height = "100%";
          resolve({
            play: () => player.playVideo(),
            pause: () => player.pauseVideo(),
            seekTo: (sec) => player.seekTo(sec, true),
            getCurrentTime: async () => player.getCurrentTime() ?? 0,
            getDuration: async () => player.getDuration() ?? 0,
            setRate: (rate) => player.setPlaybackRate(rate),
            destroy: () => {
              try {
                player.destroy();
              } catch {
                // The iframe is already gone.
              }
              mount.remove();
            },
          });
        },
        onStateChange: (event) => {
          if (event.data === api.PlayerState.PLAYING) events.onPlay?.();
          else if (event.data === api.PlayerState.PAUSED) events.onPause?.();
          else if (event.data === api.PlayerState.ENDED) events.onEnded?.();
        },
        onPlaybackRateChange: (event) => events.onRateChange?.(event.data),
        onError: () => events.onError?.("This video cannot be played. It may be private or removed."),
      },
    });
  });
}

async function createVimeo(
  mount: HTMLElement,
  source: VideoSource,
  events: VideoEvents,
): Promise<VideoController> {
  const { default: Player } = await import("@vimeo/player");
  // A Vimeo reference is a numeric ID or a full vimeo.com URL (needed for unlisted videos).
  const player = /^\d+$/.test(source.videoRef)
    ? new Player(mount, { id: Number(source.videoRef), playsinline: true })
    : new Player(mount, { url: source.videoRef as `https://vimeo.com/${string}`, playsinline: true });
  player.on("play", () => events.onPlay?.());
  player.on("pause", () => events.onPause?.());
  player.on("ended", () => events.onEnded?.());
  player.on("playbackratechange", (data: { playbackRate: number }) =>
    events.onRateChange?.(data.playbackRate),
  );
  // The SDK also reports rejected method calls here (a blocked autoplay, a refused speed).
  // Those carry a `method` and are not playback failures.
  player.on("error", (data: { method?: string }) => {
    if (!data?.method) events.onError?.("This video cannot be played. It may be private or removed.");
  });
  player.on("playing", () => events.onError?.(null));
  await player.ready();
  const frame = mount.querySelector("iframe");
  if (frame) {
    frame.title = source.title;
    frame.style.width = "100%";
    frame.style.height = "100%";
  }
  if (source.startSec > 0) await player.setCurrentTime(source.startSec).catch(() => undefined);
  const quiet = (p: Promise<unknown>) => void p.catch(() => undefined);
  return {
    play: () => quiet(player.play()),
    pause: () => quiet(player.pause()),
    seekTo: (sec) => quiet(player.setCurrentTime(sec)),
    getCurrentTime: () => player.getCurrentTime().catch(() => 0),
    getDuration: () => player.getDuration().catch(() => 0),
    setRate: (rate) => quiet(player.setPlaybackRate(rate)),
    destroy: () => {
      quiet(player.destroy());
      mount.remove();
    },
  };
}

/** Stand-in player for automated tests, where YouTube and Vimeo are unreachable. */
function createFake(mount: HTMLElement, source: VideoSource, events: VideoEvents): VideoController {
  const duration = source.durationSec ?? 600;
  let time = source.startSec;
  let rate = 1;
  let playing = false;
  mount.innerHTML = `
    <div data-testid="fake-player" style="height:100%;display:flex;flex-direction:column;gap:8px;align-items:center;justify-content:center;color:#fff;font:14px sans-serif">
      <p>Test player: ${source.videoRef}</p>
      <output data-testid="fake-time">0.0</output>
      <div style="display:flex;gap:8px">
        <button type="button" data-testid="fake-toggle" style="padding:4px 12px;background:#fff;color:#000;border-radius:6px">Play</button>
        <input data-testid="fake-seek" type="number" step="0.1" aria-label="Seek to second" style="width:80px;color:#000;background:#fff;padding:4px;border-radius:6px" />
        <button type="button" data-testid="fake-seek-go" style="padding:4px 12px;background:#fff;color:#000;border-radius:6px">Seek</button>
        <button type="button" data-testid="fake-rate" style="padding:4px 12px;background:#fff;color:#000;border-radius:6px">2x speed</button>
      </div>
    </div>`;
  const q = <T extends HTMLElement>(id: string) => mount.querySelector<T>(`[data-testid="${id}"]`)!;
  const render = () => {
    q("fake-time").textContent = time.toFixed(1);
    q("fake-toggle").textContent = playing ? "Pause" : "Play";
    q("fake-player").dataset.state = playing ? "playing" : "paused";
    q("fake-player").dataset.rate = String(rate);
  };
  const setPlaying = (next: boolean) => {
    if (playing === next) return;
    playing = next;
    render();
    if (next) events.onPlay?.();
    else events.onPause?.();
  };
  const timer = window.setInterval(() => {
    if (!playing) return;
    time = Math.min(duration, time + 0.1 * rate);
    render();
    if (time >= duration) {
      playing = false;
      render();
      events.onEnded?.();
    }
  }, 100);
  q("fake-toggle").addEventListener("click", () => setPlaying(!playing));
  q("fake-seek-go").addEventListener("click", () => {
    time = Math.max(0, Math.min(duration, Number(q<HTMLInputElement>("fake-seek").value) || 0));
    render();
  });
  q("fake-rate").addEventListener("click", () => {
    rate = 2;
    render();
    events.onRateChange?.(2);
  });
  render();
  return {
    play: () => setPlaying(true),
    pause: () => setPlaying(false),
    seekTo: (sec) => {
      time = Math.max(0, Math.min(duration, sec));
      render();
    },
    getCurrentTime: async () => time,
    getDuration: async () => duration,
    setRate: (next) => {
      rate = next;
      render();
    },
    destroy: () => {
      window.clearInterval(timer);
      mount.remove();
    },
  };
}

export function createVideo(
  mount: HTMLElement,
  source: VideoSource,
  events: VideoEvents,
): Promise<VideoController> {
  // Each player lives in its own wrapper and removes only that wrapper when destroyed, so a
  // player that is torn down late cannot wipe the one that replaced it.
  const own = document.createElement("div");
  own.style.width = "100%";
  own.style.height = "100%";
  mount.appendChild(own);
  if (source.provider === "FAKE") return Promise.resolve(createFake(own, source, events));
  const created =
    source.provider === "YOUTUBE" ? createYouTube(own, source, events) : createVimeo(own, source, events);
  created.catch(() => own.remove());
  return created;
}
