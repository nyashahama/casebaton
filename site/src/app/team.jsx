import { Reel } from './reel.jsx';
import { Scene } from './role-scenes.jsx';
import { h } from 'preact';
import { useState, useRef, useLayoutEffect } from 'preact/hooks';
import EmblaCarousel from 'embla-carousel';
import { Link, Tool, I, Face, demo, reduced, useMotion, setView } from './ui.jsx';
import data from './example.mjs';
import { roleScreen, ViewShot } from './captures.jsx';

import { departments, roles } from './departments.js';

export { departments, roles };
function Slide({ role, active, preview, standalone }) {
  const Title = standalone ? 'h2' : 'h3';
  const ref = useRef(null),
    item = roles[role];
  useMotion(ref, active, active ? '.sheet' : '.none');
  return (
    <div class="team-slide" data-scene={role} aria-hidden={!active} ref={ref}>
      <Reel active={active} label={item.short} key={String(active)}>
        {(beat) => <Scene role={role} beat={beat} />}
      </Reel>
      <div class="slide-caption">
        <Title>{item.title}</Title>
        <p>{item.description}</p>
        <div class="role-actions">
          <Link cls="link" href={demo(role)} tabIndex={active ? 0 : -1}>
            Try the {item.short} demo
          </Link>
          <button
            type="button"
            class="see-role"
            tabIndex={active ? 0 : -1}
            onClick={() => preview(roleScreen[role])}
            aria-haspopup="dialog"
            aria-label={'View ' + item.name + ' workspace'}
          >
            <I name="Maximize2" size={15} />
            See workspace
          </button>
        </div>
      </div>
    </div>
  );
}
// Keep the tab title and the page's own address in step with the role
// on screen, as if the visitor had opened that role's page.
function retitle(title, path) {
  document.title = title;
  document.querySelector('meta[property="og:title"]')?.setAttribute('content', title);
  for (const [selector, attribute] of [['link[rel="canonical"]', 'href'], ['meta[property="og:url"]', 'content']]) {
    const el = document.querySelector(selector);
    if (el) el.setAttribute(attribute, new URL(path, el.getAttribute(attribute)).href);
  }
}
export function Teams({ initial = 'clerk', standalone = false }) {
  const [screen, preview] = useState(null);
  const [selected, setSelected] = useState(Object.hasOwn(roles, initial) ? initial : 'clerk');
  const group = departments.findIndex((d) => d.roles.includes(selected)),
    list = departments[group].roles;
  const current = list.indexOf(selected),
    track = useRef(null),
    swipe = useRef(null);
  const setRole = (id) => {
    if (standalone) {
      const path = '/teams/' + id + '/';
      setView(path);
      retitle(roles[id].name + ' | Teams | CaseBaton', path);
    }
    setSelected(id);
  };
  useLayoutEffect(() => {
    const carousel = EmblaCarousel(track.current, {
      startIndex: current,
      loop: false,
      align: 'start',
      duration: 23,
      watchFocus: false,
      skipSnaps: false,
      breakpoints: { '(prefers-reduced-motion: reduce)': { duration: 0 } },
    });
    swipe.current = carousel;
    carousel.on('select', () => setRole(list[carousel.selectedScrollSnap()]));
    return () => {
      carousel.destroy();
      swipe.current = null;
    };
  }, [group]);
  const move = (idx) => swipe.current?.scrollTo((idx + list.length) % list.length, reduced());
  const Heading = standalone ? 'h1' : 'h2';
  return (
    <section class={'teams team-wash' + (standalone ? ' standalone' : '')} id="teams">
      <div class="team-wrap">
        <div class="section-intro">
          <Heading>Who takes it from here?</Heading>
          <p>Follow the same theatre list from nine different desks.</p>
        </div>
        <div class="switcher team-groups" role="group" aria-label="Choose a team">
          {departments.map((d, j) => (
            <button
              key={j}
              type="button"
              aria-pressed={group === j}
              data-team={j}
              onClick={() => group !== j && setRole(d.roles[0])}
            >
              {d.title}
            </button>
          ))}
        </div>
        <div class="team-frame">
          <div class="team-roster" role="group" aria-label="Choose a role">
            {list.map((role, j) => {
              const r = roles[role];
              return (
                <button
                  data-role={role}
                  key={role}
                  type="button"
                  aria-pressed={role === selected}
                  onClick={() => move(j)}
                  aria-label={r.name}
                  title={data.persons[r.id].name}
                >
                  <Face id={r.id} size={46} />
                  <div>
                    <b>{r.name}</b>
                    <span>{r.tag}</span>
                  </div>
                  <I name="ChevronRight" size={16} />
                </button>
              );
            })}
          </div>
          <div class="team-stage" role="region" aria-label="Team examples">
            <div class="swipe" ref={track}>
              <div class="track">
                {list.map((role) => (
                  <Slide
                    standalone={standalone}
                    key={role}
                    role={role}
                    active={role === selected}
                    preview={preview}
                  />
                ))}
              </div>
            </div>
            <div class="team-move">
              <Tool label="Previous role" icon="ChevronLeft" onClick={() => move(current - 1)} />
              <small>
                0{current + 1} / 0{list.length}
              </small>
              <Tool label="Next role" icon="ChevronRight" onClick={() => move(current + 1)} />
            </div>
            <div class="sr" role="status">
              {roles[selected].name} · {roles[selected].title}
            </div>
          </div>
        </div>
      </div>
      {screen && <ViewShot name={screen} close={() => preview(null)} />}
    </section>
  );
}
