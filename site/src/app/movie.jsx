import MEDIA from './media.js';
import { h } from 'preact';
import { useState, useRef, useEffect } from 'preact/hooks';
import { screenDemo, I, Dialog, Link } from './ui.jsx';
import timing from './movie/timing.json';
import script from './movie/copy.json';
const clock = (time) => Math.floor(time / 60) + ':' + String(Math.floor(time % 60)).padStart(2, '0');
export function Watch({ close }) {
  const [reading, read] = useState(false),
    [current, set] = useState(0),
    [failed, fail] = useState(false);
  const movie = useRef(null),
    picker = useRef(null),
    words = useRef(null);
  useEffect(() => {
    const v = movie.current;
    // WebKit can leave a default WebVTT track disabled until it is selected.
    v.querySelector('track').track.mode = 'showing';
    v.play().catch(() => {
      if (v.error) {
        fail(true);
        read(true);
      }
    });
    return () => v.pause();
  }, []);
  useEffect(() => {
    if (reading) words.current?.scrollIntoView({ block: 'nearest' });
  }, [reading]);
  useEffect(() => {
    const root = picker.current;
    if (!root) return;
    const b = root.children[current];
    root.scrollLeft = b.offsetLeft - (root.clientWidth - b.offsetWidth) / 2;
  }, [current]);
  const seek = (j) => {
    const v = movie.current;
    read(false);
    set(j);
    v.currentTime = timing.scenes[j].start + 0.01;
    v.play().catch(() => {});
  };
  const toggle = () => {
    movie.current.pause();
    read(!reading);
  };
  return (
    <Dialog cls="player" title="A change to Monday’s list" close={close}>
      <video
        ref={movie}
        controls
        playsInline
        preload="auto"
        aria-label="CaseBaton tour with fictional records"
        poster={MEDIA.poster}
        src={MEDIA.video}
        onTimeUpdate={(e) => {
          const ts = e.currentTarget.currentTime;
          set(timing.scenes.reduce((selected, s, j) => (ts >= s.start ? j : selected), 0));
        }}
        onError={() => {
          fail(true);
          read(true);
        }}
      >
        <track kind="captions" label="English" srcLang="en" default src={MEDIA.track} />
      </video>
      {failed ? (
        <p class="video-fallback">This browser couldn’t play the film. The full transcript is below.</p>
      ) : (
        <div class="movie-chapters" role="group" aria-label="Chapters" ref={picker}>
          {timing.scenes.map((scene, j) => (
            <button type="button" aria-pressed={current === j} onClick={() => seek(j)}>
              <span>{clock(scene.start)}</span>
              {scene.chapter}
            </button>
          ))}
        </div>
      )}
      <div class="movie-end">
        <button aria-expanded={reading} type="button" onClick={toggle}>
          <I name="FileText" size={17} />
          {reading ? 'Hide transcript' : 'Read transcript'}
        </button>
        <Link href={screenDemo('opening')} cls="link">
          Open demo
        </Link>
      </div>
      {reading && (
        <div class="transcript" ref={words}>
          <p>Fictional example · Synthetic narration</p>
          {script.map((s, j) => (
            <div>
              <span>{clock(timing.scenes[j].start)}</span>
              <div>
                <h3>{s.chapter}</h3>
                <p>{s.lines.join(' ')}</p>
              </div>
            </div>
          ))}
        </div>
      )}
    </Dialog>
  );
}
