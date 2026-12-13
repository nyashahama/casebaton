import { useRef } from 'react';

export function Film() {
  const dialog = useRef<HTMLDialogElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const open = () => {
    dialog.current?.showModal();
    // Browsers can require a second gesture. Native controls stay available.
    video.current?.play().catch(() => {});
  };
  return (
    <>
      <button type="button" className="watch" aria-haspopup="dialog" onClick={open}>
        <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
          <path d="M5 3 15 9 5 15Z" fill="currentColor" />
        </svg>
        Watch the demo <span>1:26</span>
      </button>
      <dialog className="film" ref={dialog} aria-labelledby="film-title" onClose={() => video.current?.pause()}>
        <header>
          <h2 id="film-title">A theatre cancellation</h2>
          <button type="button" onClick={() => dialog.current?.close()} aria-label="Close demo">×</button>
        </header>
        <video ref={video} controls playsInline preload="none" src="/media/overview.mp4">
          <track kind="captions" srcLang="en" label="English" src="/media/overview.vtt" default />
        </video>
        <p>Fictional cases with simulated hospital replies, calls and payments. <a className="link" href="/media/overview.mp4">Open video</a></p>
      </dialog>
    </>
  );
}
