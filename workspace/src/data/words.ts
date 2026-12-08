// Display words for codes that come from the hospital or the database. Requests keep the codes.

/** A hospital procedure code such as CATARACT as words: "Cataract". Mixed-case names pass through. */
export function procedureName(code: string) {
  if (!/^[A-Z0-9_ -]+$/.test(code)) return code;
  const words = code.replace(/[_-]+/g, ' ').toLowerCase().trim();
  return words.replace(/^./, (c) => c.toUpperCase());
}

/** A list revision as words. Revision 0 means the session was registered but no list is published yet. */
export const listLabel = (version: number) => (version ? `list v${version}` : 'no published list yet');
