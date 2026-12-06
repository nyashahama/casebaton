// The operating-theatre lamp and its beam: the site's signature light.
// The lamp is a static, cached image (public/lamp.svg); the beam is CSS.
// Variants: the home hero (full), inner pages (quieter), the closing
// section (standby), the 404 page (off, flickering) and note cards.

type Variant = 'hero' | 'page' | 'standby' | 'off' | 'card';

export function TheatreLight({ variant = 'hero' }: { variant?: Variant }) {
  return (
    <div className={`theatre-light is-${variant}`} aria-hidden="true">
      <img className="theatre-lamp" src={`${import.meta.env.BASE_URL}lamp.svg`} alt="" width="220" height="96" />
      <div className="theatre-cone" />
    </div>
  );
}
