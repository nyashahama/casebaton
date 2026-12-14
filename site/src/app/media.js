// Where every picture, film and download on the site lives. The files are
// in site/public; their sources are in design/casebaton (see
// design/casebaton/assets/Provenance.md and Illustrations.md).
//
// `paths` names the route in the public demo that each product capture was
// taken from (design/casebaton/source/screen/captures.json), so a capture
// can link to the live screen it shows.

const screens = [
  'today', 'sessions', 'booking', 'finance', 'audit', 'report', 'manager',
  'practice', 'surgeon', 'anaesthetist', 'pharmacy', 'opening',
];

const media = {
  ink: '/brand/signature-ink.svg',
  paper: '/brand/signature-paper.svg',
  pass: '/media/pass.webp',
  ledger: '/media/ledger.webp',
  receiver: '/media/receiver.webp',
  lens: '/media/lens.webp',
  theatre: '/media/theatre.webp',
  walkthrough: '/media/walkthrough.webp',
  handout: '/media/before-the-list.pdf',
  video: '/media/casebaton-tour.mp4',
  track: '/media/casebaton-tour.vtt',
  poster: '/media/tour-poster.jpg',
  paths: {
    today: '/clerk',
    sessions: '/clerk/lists?session=mon',
    booking: '/booker',
    finance: '/finance',
    audit: '/admin/audit',
    report: '/manager/reports',
    manager: '/manager/releases',
    practice: '/practice',
    surgeon: '/surgeon',
    anaesthetist: '/anaesthetist',
    pharmacy: '/pharmacy',
    opening: '/clerk/openings/O-1',
  },
};

for (const name of screens) {
  media[name] = `/media/screens/${name}.webp`;
  media[name + '-mobile'] = `/media/screens/${name}-mobile.webp`;
}

export default media;
