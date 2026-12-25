// The names an artist records under, from MusicBrainz's artist links: for a
// band, its members; for each person, the bands they're in and the other
// performance names of the same legal person ("is person"), plus characters
// they voice (Quasimoto). The album page counts the listener's plays under
// each name. Names only; plays are counted when the page asks.

const MAX_MEMBERS = 8;
// Prolific people have dozens of side bands and pseudonyms (Madlib: 37); names
// with no plays are dropped when the page counts them.
const MAX_NAMES = 150;

// What a person's (or legal person's) links add: bands, performance names, characters.
function namesFrom(artist) {
  const out = [];
  for (const r of artist.relations) {
    if (r.direction !== 'forward') continue;
    if (r.type === 'member of band') out.push({ mbid: r.mbid, name: r.name, role: 'group' });
    else if (r.type === 'is person' || r.type === 'voice actor') out.push({ mbid: r.mbid, name: r.name, role: 'alias' });
  }
  return out;
}

// getRelations(mbid) → { id, name, type, relations: [{ type, direction, mbid, name }] }.
// Returns { names: [{ mbid, name, role }], complete }: role 'self' | 'member' |
// 'alias' | 'group', the artist itself first; complete is false when a member's
// lookup failed (the caller keeps what was found and asks again later).
// Throws if the artist's own lookup fails.
async function collectCircle(mbid, getRelations) {
  const names = new Map();
  let complete = true;
  const add = ({ mbid: id, name, role }) => {
    if (id && name && !names.has(id) && names.size < MAX_NAMES) names.set(id, { mbid: id, name, role });
  };

  const root = await getRelations(mbid);
  add({ mbid, name: root.name, role: 'self' });

  const people = root.type === 'Group'
    ? root.relations.filter(r => r.type === 'member of band' && r.direction === 'backward').slice(0, MAX_MEMBERS)
    : [{ mbid, name: root.name }];

  // Every member by name first, so one prolific member can't crowd out the rest.
  people.forEach(person => add({ ...person, role: 'member' }));

  for (const person of people) {
    let artist;
    try {
      artist = person.mbid === mbid ? root : await getRelations(person.mbid);
    } catch {
      complete = false;
      continue;
    }
    namesFrom(artist).forEach(add);
    // A performance name points back to its legal person, who lists the rest.
    const legal = artist.relations.find(r => r.type === 'is person' && r.direction === 'backward');
    if (!legal) continue;
    add({ mbid: legal.mbid, name: legal.name, role: 'alias' });
    try {
      namesFrom(await getRelations(legal.mbid)).forEach(add);
    } catch {
      complete = false;
    }
  }
  return { names: [...names.values()], complete };
}

module.exports = { collectCircle, namesFrom, MAX_MEMBERS };
