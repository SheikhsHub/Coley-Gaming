/**
 * Murder Mystery case files: original settings, victims, suspects (the
 * players' personas), places with their own red herrings, weapons and motives.
 *
 * `{place}` in a clue template is replaced by the place where it was found.
 */

export interface Place {
  name: string;
  /** What you see when you walk in. */
  look: string;
  /** Red herrings: real things you find here that have nothing to do with the murder. */
  herrings: string[];
}

export interface CaseFile {
  id: string;
  title: string;
  tagline: string;
  intro: string;
  victim: string;
  victimNote: string;
  timeOfDeath: string;
  /** How the body was found, in the crime scene. */
  found: string;
  places: Place[];
  personas: { name: string; note: string }[];
  weapons: string[];
  motives: string[];
}

export const CASES: CaseFile[] = [
  {
    id: 'cookout',
    title: 'The Last Cookout',
    tagline: 'The grill was hot. The family was hotter.',
    intro:
      'The whole family came out for the summer reunion: music in the yard, cards on the table, smoke from the grill. Just after the fireworks, Uncle Reggie — grill master, loan shark, keeper of the secret sauce recipe — was found dead. Nobody has left. Somebody here did it.',
    victim: 'Uncle Reggie',
    victimNote: 'Grill master for thirty years. Lent everybody money. Wrote it all down in a little red book that is now missing.',
    timeOfDeath: 'around 9:40 pm, right after the fireworks',
    found: 'Uncle Reggie was found face-down by the cooler, apron still on, tongs still in his hand.',
    places: [
      { name: 'Grill', look: 'Coals still glowing. A tray of half-done ribs nobody wants to touch now.', herrings: ['A burned hot dog bun with one bite out of it.', 'An empty bottle of hot sauce, wiped clean of fingerprints — but it was always like that.'] },
      { name: 'Spades Table', look: 'Cards scattered mid-hand. Somebody was about to win a book.', herrings: ['A scorecard where someone clearly cheated in round two.', 'A sticky cup of red punch with lipstick on the rim.'] },
      { name: 'Kitchen', look: 'Pots everywhere, foil on everything, a fan buzzing in the window.', herrings: ['A pan of mac and cheese with a suspicious crater in the middle.', 'A recipe card in Grandma’s handwriting, torn in half.'] },
      { name: 'Garage', look: 'Folding chairs, a deep freezer, and the smell of motor oil.', herrings: ['An open toolbox with one wrench missing — it has been missing since Easter.', 'A cooler full of melted ice and one lonely soda.'] },
      { name: 'Front Porch', look: 'A swing creaking in the breeze. Mosquito coils burning down.', herrings: ['A pair of sunglasses left on the swing.', 'A phone face-down on the step, buzzing with a group chat.'] },
      { name: 'Pool', look: 'The water is still. A pool noodle floats in a slow circle.', herrings: ['Wet footprints from a kid who was told to stay out of the pool.', 'A towel with the price tag still on.'] },
    ],
    personas: [
      { name: 'Cousin Dre', note: 'DJ for the day. Owes Reggie for the speakers.' },
      { name: 'Auntie Pat', note: 'Brought the potato salad. Wants the sauce recipe.' },
      { name: 'Big Mike', note: 'Reggie’s brother-in-law. Lost the grill job to him in ’98.' },
      { name: 'Lil Tasha', note: 'Just back from college. Asked Reggie for a loan last week.' },
      { name: 'Deacon Earl', note: 'Says grace at every cookout. Knows everybody’s business.' },
      { name: 'Cousin Kev', note: 'Showed up late, uninvited, with a new girlfriend.' },
      { name: 'Grandma Lou', note: 'Matriarch. Sees all. Says nothing. Until now.' },
      { name: 'Neighbor Ray', note: 'Not family. Came for the food. Has complained about the noise for years.' },
    ],
    weapons: ['cast-iron skillet', 'grill tongs', 'extension cord', 'bag of charcoal', 'folding chair', 'cooler lid'],
    motives: [
      'Reggie’s little red book showed they owed him more than they could ever pay back.',
      'Reggie was going to give the secret sauce recipe to someone else.',
      'Reggie knew a family secret and threatened to tell it at dinner.',
      'Reggie was selling the family house, and they would have lost everything.',
    ],
  },
  {
    id: 'gallery',
    title: 'Death at the Gallery Opening',
    tagline: 'The art was priceless. The collector, less so.',
    intro:
      'Opening night at the Ashford Gallery: champagne, a string quartet, and a new painting worth more than the building. During the toast the lights flickered. When they came back on, the collector Victor Lane was dead behind the velvet rope — and the painting was still on the wall. So why did he die?',
    victim: 'Victor Lane',
    victimNote: 'Famous collector. Made artists rich, then ruined them. Carried a ledger of fakes he planned to expose tonight.',
    timeOfDeath: 'around 8:15 pm, during the toast',
    found: 'Victor Lane lay behind the velvet rope, champagne flute shattered beside him, eyes on the painting.',
    places: [
      { name: 'Main Hall', look: 'White walls, one enormous canvas, a velvet rope that is now crooked.', herrings: ['A guest book where someone signed “Picasso”.', 'A spilled tray of tiny crab cakes.'] },
      { name: 'Sculpture Garden', look: 'Lanterns, marble figures, and a fountain with coins in it.', herrings: ['A coin in the fountain from a country that no longer exists.', 'A broken statue finger — it broke years ago, the label says so.'] },
      { name: 'Artist Studio', look: 'Turpentine smell, half-finished canvases, a radio playing jazz.', herrings: ['A sketch of the victim, with devil horns drawn on.', 'A paint palette, still wet, in every colour but red.'] },
      { name: 'Gift Shop', look: 'Postcards, tote bags, and a till left open.', herrings: ['A receipt for forty postcards of the same painting.', 'A snow globe of the gallery, cracked.'] },
      { name: 'Rooftop Bar', look: 'City lights and an abandoned DJ booth.', herrings: ['A business card for a private detective.', 'Two glasses, one with ice still melting.'] },
      { name: 'Storage Vault', look: 'Crates, bubble wrap, and a security camera that was unplugged.', herrings: ['A crate labelled FRAGILE that is completely empty.', 'A forged certificate — for a painting nobody here owns.'] },
    ],
    personas: [
      { name: 'Sienna Cruz', note: 'The artist. Victor called her work “wallpaper” in print.' },
      { name: 'Marcus Hale', note: 'Gallery owner. Deep in debt to Victor.' },
      { name: 'Professor Ode', note: 'Art historian. Says the painting is a fake.' },
      { name: 'Jules Park', note: 'Victor’s assistant. Knows where every secret is filed.' },
      { name: 'Countess Mira', note: 'Rival collector. Outbid by Victor three times this year.' },
      { name: 'Dex Romero', note: 'Security guard. Was not at his post during the toast.' },
      { name: 'Nina Bright', note: 'Critic. Writes the reviews that make or break careers.' },
      { name: 'Theo Grant', note: 'Young painter. Victor bought his first piece — and then sold it at a loss to embarrass him.' },
    ],
    weapons: ['marble bust', 'poisoned champagne', 'palette knife', 'picture wire', 'bronze award', 'heavy frame'],
    motives: [
      'Victor’s ledger proved they had sold a forgery.',
      'Victor was about to ruin their career in tomorrow’s paper.',
      'Victor had cut them out of a fortune in his will.',
      'Victor was blackmailing them over an old scandal.',
    ],
  },
  {
    id: 'lounge',
    title: 'Blackout at the Blue Note Lounge',
    tagline: 'The band played on. One guest didn’t.',
    intro:
      'Friday night at the Blue Note Lounge: candles, a smoky trumpet, and a packed room. At the end of the second set the power cut out for ninety seconds. When the lights came back, club owner Lionel “Sugar” Banks was slumped at his own corner table. The doors were locked. The killer is still in the room.',
    victim: 'Sugar Banks',
    victimNote: 'Owned the club for twenty years. Sold it secretly last week. Told no one — or so he thought.',
    timeOfDeath: 'around 11:30 pm, during the blackout',
    found: 'Sugar Banks was slumped at his corner table, a lit cigar still burning in the ashtray.',
    places: [
      { name: 'Stage', look: 'Instruments abandoned mid-song. A spotlight stuck on an empty mic.', herrings: ['A set list with one song crossed out three times.', 'A trumpet mute with gum stuck inside.'] },
      { name: 'Bar', look: 'Rows of bottles, a register drawer hanging open.', herrings: ['A cocktail napkin with a phone number and a heart.', 'A tip jar that is suddenly very full.'] },
      { name: 'Dressing Room', look: 'Mirror lights, sequins, flowers from an admirer.', herrings: ['A bouquet with no card, just a pressed petal.', 'Stage makeup in a shade nobody here wears.'] },
      { name: 'Back Office', look: 'A safe, a ledger, and a photo of Sugar with a famous singer.', herrings: ['A bill from the electric company, three months overdue.', 'A framed gold record — the frame is real, the record is not.'] },
      { name: 'Coat Check', look: 'Racks of coats, a bell, and a ticket book.', herrings: ['A coat with a pocket full of sunflower seeds.', 'A lost umbrella with initials that match no one.'] },
      { name: 'Alley Door', look: 'Rain, a flickering bulb, and a fire exit propped open with a brick.', herrings: ['Cigarette butts — dozens, from many nights.', 'A cat that refuses to explain itself.'] },
    ],
    personas: [
      { name: 'Smooth Calvin', note: 'Trumpet player. Sugar fired him tonight, then rehired him an hour later.' },
      { name: 'Miss Velvet', note: 'Headline singer. Her contract ends Sunday.' },
      { name: 'Benny Ice', note: 'Bartender. The register is short and he knows it.' },
      { name: 'Detective (Ret.) Moss', note: 'Regular customer. Retired cop. Still carries a notebook.' },
      { name: 'Lola Grace', note: 'Coat check. Hears every whisper in the room.' },
      { name: 'Mr. Kingston', note: 'The quiet buyer who signed the papers last week.' },
      { name: 'Ruby Fox', note: 'Sugar’s ex-wife. Here “just for the music”.' },
      { name: 'Junior Banks', note: 'Sugar’s son. Thought the club would be his one day.' },
    ],
    weapons: ['candlestick lamp', 'microphone cord', 'champagne bottle', 'letter opener', 'pool cue', 'brass ashtray'],
    motives: [
      'Sugar had sold the club out from under them.',
      'Sugar found out they had been stealing from the register for years.',
      'Sugar was about to reveal who really wrote the club’s biggest hit.',
      'Sugar had changed his will that very morning.',
    ],
  },
];

/** Physical traits every suspect has, in public. The killer’s traits leave evidence. */
export const TRAIT_CATS = [
  { id: 'shoes', label: 'Shoes', values: ['boots', 'sneakers', 'dress shoes', 'sandals'] },
  { id: 'extra', label: 'Wearing', values: ['glasses', 'a hat', 'a watch', 'a gold chain'] },
  { id: 'hand', label: 'Hand', values: ['left-handed', 'right-handed'] },
] as const;
export type TraitCat = (typeof TRAIT_CATS)[number]['id'];

export const TRAIT_ICON: Record<string, string> = {
  boots: '🥾',
  sneakers: '👟',
  'dress shoes': '👞',
  sandals: '🩴',
  glasses: '👓',
  'a hat': '🎩',
  'a watch': '⌚',
  'a gold chain': '📿',
  'left-handed': '🤚L',
  'right-handed': 'R✋',
};

/** Two wordings for each trait clue, so repeated clues read differently. */
export const TRAIT_CLUES: Record<string, [string, string]> = {
  boots: ['Heavy boot prints at the {place}, heading for the door.', 'A clump of mud from a boot tread, still wet, by the {place}.'],
  sneakers: ['A sneaker scuff on the {place} floor — someone left in a hurry.', 'A sneaker lace, snapped, caught on a nail at the {place}.'],
  'dress shoes': ['A hard-soled dress-shoe print, sharp and clean, at the {place}.', 'A shoe-shine smear on the {place} floorboards.'],
  sandals: ['A sandal strap, torn off, left at the {place}.', 'Bare toe prints next to a sandal sole at the {place}.'],
  glasses: ['A cracked lens from a pair of glasses at the {place}.', 'A tiny glasses screw on the {place} floor.'],
  'a hat': ['A hat lying upside down at the {place}, brim bent.', 'Hat-band fibres snagged on a hook at the {place}.'],
  'a watch': ['A broken watch strap — not the victim’s — at the {place}.', 'A watch face, stopped at the time of death, at the {place}.'],
  'a gold chain': ['A gold chain link caught on the victim’s sleeve — found at the {place}.', 'A gold clasp, freshly snapped, at the {place}.'],
  'left-handed': ['A note at the {place} written by a left hand — the ink smeared to the right.', 'The bruise pattern found at the {place} shows a left-handed blow.'],
  'right-handed': ['A note at the {place} written by a right hand, slanting hard.', 'The bruise pattern found at the {place} shows a right-handed blow.'],
};

export function caseById(id: string): CaseFile {
  return CASES.find((c) => c.id === id) ?? CASES[0]!;
}

export const CASE_OPTIONS = [
  { id: 'random', label: 'Surprise me', hint: 'A random case file.' },
  ...CASES.map((c) => ({ id: c.id, label: c.title, hint: c.tagline })),
];
