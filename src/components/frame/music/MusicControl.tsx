import { useRef, useState } from "react";
import { useOptionalMusic } from "../../../audio/context";
import { MOOD_META } from "../../../audio/types";
import { Icon } from "../../../ui/icons/Icon";
import { Panel } from "../../chrome/Panel";
import { ESCAPE } from "../../overlays/escapeStack";
import { Popover } from "../../overlays/Popover";
import { Tooltip } from "../../overlays/Tooltip";
import { Tip, TipBody } from "../parts";

/**
 * Plain, Imperator-style Music toggle and compact marble player popover:
 * Track name + mood on the first row, plain Prev / Play-Pause / Next controls
 * on the second row, and mute + thin volume slider + percent on the third.
 */
export function MusicToggle({ slotPopover = true }: { slotPopover?: boolean }) {
  const music = useOptionalMusic();
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);

  if (!music) return null;

  const { snapshot, currentTrack } = music;
  const { settings, phase, gameplayMood, restRemainingSec, error } = snapshot;
  const moodMeta = MOOD_META[gameplayMood];
  const isPlaying =
    settings.enabled && (phase === "playing" || phase === "resting") && !settings.muted;
  const isActive = settings.enabled && (phase === "playing" || phase === "resting");
  const isOff =
    !settings.enabled ||
    settings.muted ||
    phase === "paused" ||
    phase === "stopped" ||
    phase === "waiting-gesture";
  const volPercent = Math.round(settings.volume * 100);
  const trackCount = snapshot.tracks.filter((t) => t.enabled).length;

  return (
    <>
      <Tooltip
        content={
          <Tip title="Music">
            <TipBody>
              {currentTrack
                ? `${currentTrack.title} · ${moodMeta.label}.`
                : "Toggle music, adjust volume, or skip to the previous or next song."}
            </TipBody>
          </Tip>
        }
        triggerClassName="mus-toggle-tip"
      >
        <button
          aria-expanded={open}
          aria-haspopup="dialog"
          aria-label={
            currentTrack
              ? `Music: ${currentTrack.title}, ${isOff ? "off" : "playing"}`
              : `Music, ${isOff ? "off" : "on"}`
          }
          className={`mus-btn${isPlaying ? " is-playing" : ""}${isOff ? " is-off" : ""}`}
          data-c="music-btn"
          onClick={() => setOpen((value) => !value)}
          ref={button}
          type="button"
        >
          <Icon glyph={isOff ? "lyreOff" : "lyre"} size="rail" />
        </button>
      </Tooltip>
      {open ? (
        <Popover
          align="end"
          anchor={button}
          ariaLabel="Music player"
          className={slotPopover ? "top-pop mus-pop" : "top-pop"}
          dismissOnOutside
          escapeRank={ESCAPE.menu}
          focusFirst
          onDismiss={() => setOpen(false)}
          preferredPlacement="below"
          slot={slotPopover}
        >
          <Panel className="mus-card" corners={slotPopover ? ["bl"] : ["tl", "tr", "bl", "br"]}>
            <div className="mus-row mus-title-row">
              <span className="mus-now-title" data-truncates="summary">
                {currentTrack?.title ?? "No track"}
              </span>
              <span className="mus-mood-tag">
                {phase === "resting" && restRemainingSec > 0
                  ? `${moodMeta.short} · ${restRemainingSec}s`
                  : moodMeta.short}
              </span>
            </div>

            <div aria-label="Playback controls" className="mus-row mus-transport" role="group">
              <Tooltip content={<Tip title="Previous song" />}>
                <button
                  aria-disabled={trackCount === 0 || undefined}
                  aria-label="Previous song"
                  className="mus-plain-btn"
                  data-c="music-prev"
                  onClick={() => {
                    if (trackCount > 0) music.previousTrack();
                  }}
                  type="button"
                >
                  <Icon glyph="prevTrack" size="inline" />
                </button>
              </Tooltip>

              <Tooltip content={<Tip title={isActive ? "Pause" : "Play"} />}>
                <button
                  aria-disabled={(!isActive && trackCount === 0) || undefined}
                  aria-label={isActive ? "Pause" : "Play"}
                  aria-pressed={isActive}
                  className={`mus-plain-btn mus-play-btn${isActive ? " is-on" : ""}`}
                  data-c="music-play-toggle"
                  onClick={() => {
                    if (isActive || trackCount > 0) music.toggleEnabled();
                  }}
                  type="button"
                >
                  <Icon glyph={isActive ? "pause" : "play"} size="inline" />
                  <span>{isActive ? "Pause" : "Play"}</span>
                </button>
              </Tooltip>

              <Tooltip content={<Tip title="Next song" />}>
                <button
                  aria-disabled={trackCount === 0 || undefined}
                  aria-label="Next song"
                  className="mus-plain-btn"
                  data-c="music-next"
                  onClick={() => {
                    if (trackCount > 0) music.nextTrack();
                  }}
                  type="button"
                >
                  <Icon glyph="nextTrack" size="inline" />
                </button>
              </Tooltip>
            </div>

            <div aria-label="Music volume" className="mus-row mus-vol-row" role="group">
              <Tooltip content={<Tip title={settings.muted ? "Unmute (M)" : "Mute (M)"} />}>
                <button
                  aria-label={settings.muted ? "Unmute music" : "Mute music"}
                  aria-pressed={settings.muted}
                  className="mus-plain-btn"
                  data-c="music-mute"
                  onClick={music.toggleMute}
                  type="button"
                >
                  <Icon
                    glyph={settings.muted || volPercent === 0 ? "volumeMute" : "volume"}
                    size="inline"
                  />
                </button>
              </Tooltip>
              <input
                aria-label="Music volume"
                aria-valuetext={settings.muted ? "Muted" : `${volPercent} percent`}
                className="menu-scale"
                data-c="music-volume"
                max={100}
                min={0}
                onChange={(event) => music.setVolume(Number(event.target.value) / 100)}
                step={1}
                type="range"
                value={settings.muted ? 0 : volPercent}
              />
              <span className="mus-vol-num" data-c="music-volume-readout">
                {settings.muted || volPercent === 0 ? "0%" : `${volPercent}%`}
              </span>
            </div>

            {error ? (
              <p className="mus-error" role="alert">
                {error}
              </p>
            ) : null}
          </Panel>
        </Popover>
      ) : null}
    </>
  );
}
