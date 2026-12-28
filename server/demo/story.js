// The demo's invented listener. Nothing here is real listening: plays, ratings,
// notes, tags, sources and dates are all made up for the demo. Albums are named
// by title as in demo/albums.json.

// How each album was listened to. plays is roughly how many tracks were played
// in two years; when is the busiest time, in days ago.
const OBSESSIONS = [
  ['In Rainbows', 390, 40], ['Heaven or Las Vegas', 360, 8], ['Madvillainy', 340, 210], ['Titanic Rising', 310, 95],
  ['Mezzanine', 290, 300], ['Donuts', 280, 5], ['Carrie & Lowell', 260, 400], ['Untrue', 250, 60],
];

// Loved once, then dropped: "Haven't played in a while".
const DROPPED = [
  ['Is This It', 150, 560], ['OK Computer', 180, 480], ['The Black Saint And The Sinner Lady', 70, 420],
  ['Pinkerton', 140, 610], ['Blood On The Tracks', 110, 520], ['XO', 130, 450], ['Channel Orange', 120, 500],
  ['Merriweather Post Pavilion', 125, 590], ['Tapestry', 95, 380], ['Dummy', 135, 440], ['Fleet Foxes', 100, 640],
  ['Nevermind', 115, 660],
];

// Only a few tracks ever played: "Only heard part of". The number is how many tracks.
const PARTIAL = [
  ['Double Nickels on the Dime', 60, 9], ['TNT', 40, 3], ['The ArchAndroid', 48, 5], ['My Beautiful Dark Twisted Fantasy', 52, 4],
  ['Yankee Hotel Foxtrot', 45, 4], ['Feed the Animals', 38, 4],
];

// Waiting to be heard.
const QUEUED = ['Permafrost', 'Visions', 'The Glow, Pt. 2', 'Replica', 'Goat', 'Begin', 'Heaven To A Tortured Mind'];

// Played in the last week, so "Last 7 days" and the inbox have something to show.
const THIS_WEEK = ['Heaven or Las Vegas', 'Donuts', 'In Rainbows', 'Bloom', 'Treasure', 'Cosmogramma', 'Pink Moon',
  'Essex Honey', 'Lonerism', 'Untrue', 'Drunk'];

const TOP_SHELF = ['In Rainbows', 'Heaven or Las Vegas', 'Madvillainy', 'Titanic Rising', 'Untrue', 'Mezzanine',
  'Pink Moon', 'Donuts', 'Night Song', 'The Black Saint And The Sinner Lady'];

// [title, rating out of 10, days ago, note or null]
const LOG = [
  ['Heaven or Las Vegas', 10, 6, 'I still can’t tell you one lyric and it doesn’t matter at all. Played it twice, then sat in the car for the last song.'],
  ['Donuts', 9.5, 4, 'Short tracks, but it never feels like a sketchbook. “Workinonit” into the rest of side one is the best argument for headphones I own.'],
  ['In Rainbows', 10, 38, 'The warmest thing they made. “Nude” at one in the morning did the job again.'],
  ['Pink Moon', 9, 3, 'Twenty-eight minutes and nothing extra in the room. Best heard before anyone else is up.'],
  ['Titanic Rising', 9.5, 90, 'Sounds like a seventies radio hit playing under water. “Movies” is enormous.'],
  ['Untrue', 9, 55, 'Night bus music. I finally heard it on an actual night bus and now I get it.'],
  ['Madvillainy', 9.5, 205, 'Every time I think I’ve found the favorite verse there’s another one behind it.'],
  ['Mezzanine', 9, 290, 'Heavy, slow and a little frightening. Turn “Angel” up until the shelf moves.'],
  ['Carrie & Lowell', 9, 398, 'Not an album for every week. Beautiful when it is the right week.'],
  ['Night Song', 9, 130, 'Went in knowing nothing and stayed for the whole thing. The voice does more than any lyric sheet could.'],
  ['Essex Honey', 8.5, 5, 'New to me this month. Quiet on the first listen, completely lived in by the third.'],
  ['Harmony in Ultraviolet', 8, 150, 'Good for working. Also good for staring at a wall, which is most of what I did.'],
  ['Bug', 7.5, 170, '“Freak Scene” is a perfect song and the rest is a good argument about it.'],
  ['Mother Earth’s Plantasia', 8, 75, 'Played it for the plants as instructed. The basil looks unmoved. I had a lovely time.'],
  ['The Velvet Rope', 8.5, 110, 'Braver and stranger than the singles let on. The interludes earn their place.'],
  ['OK Computer', 9, 478, null], ['Is This It', 8.5, 555, null], ['Dummy', 9, 436, null], ['Pinkerton', 7.5, 606, null],
  ['The Black Saint And The Sinner Lady', 9.5, 418, null], ['Blood On The Tracks', 9, 515, null], ['XO', 8.5, 447, null],
  ['Tapestry', 8, 377, null], ['Treasure', 8.5, 12, null], ['Bloom', 8.5, 20, null], ['Cosmogramma', 8, 26, null],
  ['Selected Ambient Works 85-92', 9, 140, null], ['Music Has The Right To Children', 9, 180, null], ['Grace', 8.5, 260, null],
  ['Disintegration', 9, 230, null], ['The Queen Is Dead', 8.5, 320, null], ['Person Pitch', 8, 200, null],
  ['Lonerism', 8, 14, null], ['Flower Boy', 8, 100, null], ['Blonde', 9, 65, null], ['Slanted & Enchanted', 7.5, 350, null],
  ['Come Away With Me', 7, 270, null], ['Parklife', 7, 340, null], ['Soul Mining', 8, 48, null], ['Transformer', 8, 240, null],
  ['Drunk', 8, 9, null], ['Nevermind', 8, 655, null], ['In Rainbows', 9.5, 610, null], ['Donuts', 9, 330, null],
];

const TAGS = {
  'late night': ['Untrue', 'Mezzanine', 'Dummy', 'In Rainbows', 'Harmony in Ultraviolet', 'Tri Repetae', 'Blonde', 'Kid A'],
  'headphones': ['Donuts', 'Cosmogramma', 'Heaven or Las Vegas', 'Fantasma', 'Lunatic Harness', 'Person Pitch', 'Replica'],
  'sunday morning': ['Pink Moon', 'Tapestry', 'Chet Baker Sings', 'Come Away With Me', 'Fleet Foxes', 'Mother Earth’s Plantasia'],
  'rainy day': ['Carrie & Lowell', 'Grace', 'Titanic Rising', 'XO', 'Dragging a Dead Deer Up a Hill', 'Just For A Day'],
  'road trip': ['Is This It', 'Drums And Wires', 'My Aim Is True', 'Lonerism', 'Feed the Animals', 'Favourite Worst Nightmare'],
  'for working': ['Music For Films', 'Ambient 4: On Land', 'Selected Ambient Works 85-92', 'And Their Refinement of the Decline', '76:14', 'TNT'],
};

// Saved shelves: tag names are turned into ids when the shelf is made.
const SHELVES = [
  { name: 'Late night', filters: { tag: ['late night'] }, sort: 'plays', style: 'ledge' },
  { name: 'Calm and dark', filters: { energy: ['calm'], feel: ['dark'] }, sort: 'energy', style: 'ledge' },
  { name: 'Best of the nineties', filters: { decade: ['1990s'], rated: ['rated'] }, sort: 'rating', style: 'spines' },
];

// Where albums came from: [source type, detail]. Handed out in turn.
const SOURCES = [
  ['friend', 'Maya'], ['manual', null], ['radio', 'Late show'], ['publication', 'Year-end list'], ['friend', 'Theo'],
  ['shazam', null], ['video', 'Live session'], ['manual', null], ['forum', null], ['social', null],
];

// Played a lot but never added: the Listened pile. From the albums not on the shelf.
const PILE = [
  ['Currents', 240], ['Geogaddi', 160], ['Depression Cherry', 150], ['Syro', 120], ['The Soft Bulletin', 110], ['Igor', 105],
  ['InnerSpeaker', 95], ['Michigan', 90], ['Meat Is Murder', 80], ['Feels', 75], ['Skiptracing', 70], ['Halcyon Digest', 65],
];

module.exports = { OBSESSIONS, DROPPED, PARTIAL, QUEUED, THIS_WEEK, TOP_SHELF, LOG, TAGS, SHELVES, SOURCES, PILE };
