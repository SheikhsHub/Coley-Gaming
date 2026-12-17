import { EXTRA_SKETCH_WORDS } from './extraPrompts';

/**
 * Sketch It word packs (brief §6.5). Each pack starts with the brief's own
 * examples and is expanded to at least 40 drawable words in the same spirit.
 */
export interface WordPack {
  id: string;
  label: string;
  words: string[];
}

export const PACKS: WordPack[] = [
  {
    id: '90s',
    label: '90s nostalgia',
    words: [
      'Game Boy', 'Tamagotchi', 'pager', 'Walkman', 'Blockbuster', 'dial-up modem', 'Super Soaker',
      'flip phone', 'boombox', 'cassette tape', 'VHS tape', 'floppy disk', 'Discman', 'Furby', 'Beanie Baby',
      'slap bracelet', 'scrunchie', 'overalls', 'Pokémon cards', 'Nintendo 64', 'Polaroid camera', 'lava lamp',
      'pogs', 'Etch A Sketch', "Rubik's Cube", 'rollerblades', 'Trapper Keeper', 'cordless phone',
      'answering machine', 'mixtape', 'bucket hat', 'windbreaker', 'Lite-Brite', 'Bop It', 'Easy-Bake Oven',
      'phone booth', 'butterfly clips', 'jelly sandals', 'TV on a cart', 'Gak', 'yo-yo', 'Hacky Sack',
      'Moon Shoes', 'Tickle Me Elmo', 'frosted tips',
    ],
  },
  {
    id: 'cookout',
    label: 'Cookout and family',
    words: [
      'grandma', 'uncle at the grill', 'potato salad', 'folding chairs', "kids' table",
      'cooler full of drinks', 'paper plates', 'foil pan', 'hot dog', 'burger', 'ribs', 'corn on the cob',
      'watermelon', 'baked beans', 'mac and cheese', 'sweet tea', 'lemonade', 'cornhole', 'water balloons',
      'sprinkler', 'bug spray', 'citronella candle', 'Bluetooth speaker', 'DJ', 'auntie with the camera',
      'foil-wrapped plate', 'lawn chair', 'charcoal bag', 'grill smoke', 'dominoes', 'red cup',
      'napkins blowing away', 'fly swatter', 'picnic table', 'pop-up tent', 'kiddie pool', 'sparklers',
      'long line for food', 'spatula', 'ketchup bottle', 'ice bag', 'bag of chips', 'family photo', 'baby in a stroller',
    ],
  },
  {
    id: 'modern',
    label: 'Modern life',
    words: [
      'Ozempic', 'Ring doorbell', 'air fryer', 'group chat', 'Uber', 'self-checkout', 'selfie stick', 'smartwatch',
      'AirPods', 'video call', 'phone charger', 'low battery', 'QR code', 'Wi-Fi', 'binge-watching', 'food delivery',
      'robot vacuum', 'e-scooter', 'electric car', 'standing desk', 'working from home', 'face mask', 'hand sanitizer',
      'password', 'emoji', 'hashtag', 'influencer', 'podcast', 'ring light', 'smart speaker', 'drone', 'tablet',
      'package on the porch', 'latte', 'avocado toast', 'fitness tracker', 'pickleball', 'dance trend',
      'voice note', 'screenshot', 'text message', 'water bottle', 'tangled cable', 'muted on Zoom',
    ],
  },
  {
    id: 'crew',
    label: 'Our crew',
    words: [
      'blow dryer', 'salon chair', 'lace front', 'college dorm', 'slam dunk', 'flat iron', 'hair rollers',
      'edge control', 'bonnet', 'box braids', 'wig stand', 'nail salon', 'false eyelashes', 'lipstick', 'curling iron',
      'shampoo bowl', 'scissors', 'barber clippers', 'basketball hoop', 'jump shot', 'sneakers', 'jersey',
      'scoreboard', 'referee whistle', 'crossover', 'free throw', 'graduation cap', 'diploma', 'textbook', 'backpack',
      'dining hall', 'roommate', 'bunk bed', 'mini fridge', 'ramen noodles', 'all-nighter', 'library', 'lecture hall',
      'spring break', 'hair appointment', 'mirror selfie', 'bonnet dryer', 'press-on nails', 'buzzer beater',
    ],
  },
  {
    id: 'classics',
    label: 'Black American classics',
    words: [
      'Soul Train line', 'family reunion T-shirts', 'durag', 'hot comb', 'Sunday dinner',
      'HBCU marching band', 'Electric Slide', 'step show', 'church fan', 'church hat', 'choir robe', 'gospel choir',
      'collard greens', 'cornbread', 'sweet potato pie', 'peach cobbler', 'fried chicken', 'red velvet cake',
      'Double Dutch', 'block party', 'fire hydrant spray', 'ice cream truck', 'barbershop', 'record player',
      'afro pick', 'high-top fade', 'Juneteenth', 'kente stole', 'Cupid Shuffle', 'praise dance', 'potluck',
      'plastic-covered couch', 'candy dish', 'Easter speech', 'cocoa butter', 'satin pillowcase', 'deviled eggs',
      'drumline', 'graduation party', 'spades game', 'china plates', 'Sunday suit',
      'big family photo', 'bowl of grits',
    ],
  },
];

/**
 * Sketch It's default: familiar objects, animals and simple scenes with a
 * shape you can draw in a few lines. One or two words, no qualifiers; the
 * drawing and the timer set the difficulty.
 */
export const EVERYDAY_ID = 'everyday';
export const SCENES_ID = 'scenes';

const EVERYDAY: WordPack = {
  id: EVERYDAY_ID,
  label: 'Everyday things',
  words: [
    'kite', 'umbrella', 'ladder', 'spider', 'crown', 'backpack', 'jellyfish', 'lighthouse', 'roller skates',
    'water bottle', 'bucket', 'mailbox', 'balloon', 'stop sign', 'sandcastle', 'pirate ship', 'traffic light', 'snow globe', 'treasure chest', 'binoculars',
    'fishing rod', 'birthday cake', 'key', 'light bulb', 'candle', 'clock', 'glasses', 'hammer', 'toothbrush', 'guitar', 'drum',
    'bicycle', 'skateboard', 'rocket', 'airplane', 'sailboat', 'train', 'car', 'hot air balloon', 'anchor',
    'teapot', 'chair', 'lamp', 'camera', 'envelope', 'gift', 'trophy', 'magnet', 'bell', 'flashlight', 'tent',
    'castle', 'house', 'bridge', 'windmill', 'tractor', 'helicopter', 'snowman', 'rainbow', 'tree', 'flower',
    'cactus', 'mushroom', 'volcano', 'mountain', 'island', 'campfire', 'cat', 'dog', 'fish', 'snake', 'turtle',
    'rabbit', 'elephant', 'giraffe', 'octopus', 'snail', 'butterfly', 'bee', 'owl', 'penguin', 'frog', 'crab',
    'shark', 'whale', 'duck', 'pig', 'starfish', 'ladybug', 'dinosaur', 'pizza', 'ice cream cone',
    'banana', 'apple',
  ],
};

const SCENES: WordPack = {
  id: SCENES_ID,
  label: 'Silly scenes',
  words: [
    'dog on a skateboard', 'penguin with a scarf', 'cat in a box', 'raccoon in a trash can', 'fish in a bowl',
    'bird in a nest', 'spider on a web', 'frog on a lily pad', 'mouse with cheese', 'monkey on a bike',
    'turtle with a crown', 'bear with a balloon', 'owl with glasses', 'duck with an umbrella', 'pig in the mud',
    'cat with a kite', 'snail on a skateboard', 'elephant in a tutu', 'shark wearing sunglasses', 'ghost riding a bike', 'robot with a flower',
  ],
};

/**
 * Themed-pack prompts Sketch It leaves out because a drawing can't show
 * them (plated dishes, ideas, dances). Imposter, where players describe the
 * word instead of drawing it, still uses them.
 */
export const HARD_TO_DRAW = new Set([
  'red velvet cake', 'Sunday dinner', 'potluck', 'sweet potato pie', 'peach cobbler', 'collard greens', 'cornbread',
  'bowl of grits', 'deviled eggs', 'mac and cheese', 'baked beans', 'potato salad', 'sweet tea',
  'Juneteenth', 'Easter speech', 'Electric Slide', 'Cupid Shuffle', 'praise dance', 'password', 'group chat', 'Wi-Fi',
  'influencer', 'binge-watching', 'working from home', 'all-nighter', 'roommate', 'spring break', 'hair appointment',
  'Ozempic', 'podcast', 'voice note', 'food delivery', 'edge control', 'crossover', 'Gak',
  // Multi-word / overly complex Sketch It prompts (Imposter still keeps them in PACKS).
  'uncle at the grill', 'cooler full of drinks', 'corn on the cob', 'citronella candle', 'auntie with the camera',
  'foil-wrapped plate', 'napkins blowing away', 'long line for food', 'bag of chips', 'baby in a stroller',
  'Bluetooth speaker', 'package on the porch', 'muted on Zoom', 'self-checkout', 'dance trend', 'tangled cable',
  'fitness tracker', 'dial-up modem', 'Etch A Sketch', 'Trapper Keeper', 'answering machine', 'Easy-Bake Oven',
  'TV on a cart', 'Tickle Me Elmo', 'frosted tips', 'Pokémon cards',
]);

export const SHARED_MOMENTS_ID = 'shared-moments';
export const SHARED_MOMENTS_LABEL = 'Shared Moments';

/** Resolve saved Sketch It selections from before the two packs merged. */
export function sketchPackId(id: string | undefined): string | undefined {
  return id === 'crew' || id === 'classics' ? SHARED_MOMENTS_ID : id;
}

const SHARED_MOMENTS: WordPack = {
  id: SHARED_MOMENTS_ID,
  label: SHARED_MOMENTS_LABEL,
  words: [
    'blow dryer', 'salon chair', 'flat iron', 'hair rollers', 'box braids', 'wig stand', 'nail salon',
    'false eyelashes', 'lipstick', 'curling iron', 'shampoo bowl', 'barber clippers',
    'mirror selfie', 'bonnet dryer', 'press-on nails', 'salon cape', 'styling comb',
    'makeup sponge', 'manicure table', 'barber pole', 'facial roller', 'claw clip',
    'barbershop', 'afro pick', 'high-top fade', 'satin pillowcase',
    'college dorm', 'graduation cap', 'diploma', 'textbook', 'dining hall', 'bunk bed', 'mini fridge',
    'ramen noodles', 'library', 'lecture hall', 'graduation gown', 'dorm key', 'desk organizer',
    'slam dunk', 'basketball hoop', 'jump shot', 'sneakers', 'jersey', 'scoreboard', 'referee whistle', 'free throw',
    'buzzer beater', 'practice jersey', 'mascot costume', 'pom-poms', 'team trophy',
    'locker bench', 'derby helmet', 'sweatband', 'Double Dutch',
    'reunion shirt', 'name tag', 'block party', 'fire hydrant', 'ice cream truck',
    'record player', 'vinyl record', 'drumline', 'marching baton', 'drum major', 'tambourine',
    'graduation party', 'family photo', 'candy dish', 'candy jar', 'picket fence', 'porch swing',
    'cookout banner', 'fish basket', 'porch railing', 'community garden', 'grandfather clock',
    'rocking chair', 'quilting frame',
  ],
};

/** Around the house: the easiest things to draw, used first in a game. */
const HOME_EASY = [
  'toothbrush', 'razor', 'spoon', 'fork', 'cup', 'comb', 'sock', 'shoe', 'hat', 'bed', 'door', 'window', 'phone',
  'TV', 'pencil', 'book', 'scissors', 'sun', 'moon', 'star', 'heart', 'cloud', 'teddy bear', 'bear', 'horse', 'deer',
  'cow', 'bird', 'baby bottle', 'toilet paper', 'soap', 'fridge', 'microwave', 'pot', 'frying pan', 'bowl', 'plate',
  'table', 'couch', 'pillow', 'towel', 'shirt', 'pants', 'dress', 'belt', 'ring', 'necklace', 'watch', 'egg', 'cookie',
  'carrot', 'cheese', 'bread', 'donut', 'hot dog', 'hamburger', 'french fries', 'mug', 'bottle', 'jar', 'box', 'bag',
];

/** Owner's deck, Dec 2026: Simple words are easy (tier 1), Easy words medium, Medium words hard. */
const DECK_SIMPLE = [
  'apple', 'banana', 'pizza', 'cupcake', 'taco', 'pretzel', 'ice cream', 'carrot', 'chair', 'spoon', 'key', 'clock',
  'lamp', 'scissors', 'ladder', 'broom', 'shoe', 'hat', 'glasses', 'umbrella', 'backpack', 'mitten', 'crown', 'ring',
  'sun', 'cloud', 'rainbow', 'tree', 'flower', 'leaf', 'star', 'moon', 'cat', 'dog', 'fish', 'bird', 'snake', 'spider',
  'boat', 'train',
];
const DECK_EASY = [
  'lighthouse', 'tornado', 'cactus', 'submarine', 'skateboard', 'pineapple', 'volcano', 'campfire', 'scarecrow',
  'hammock', 'flamingo', 'snowman', 'hourglass', 'helicopter', 'treehouse', 'anchor', 'igloo', 'telescope', 'giraffe',
  'toaster',
];
const DECK_MEDIUM = [
  'sleepwalking', 'quicksand', 'brainstorm', 'time machine', 'sunburn', 'tightrope walker', 'drive-thru', 'photobomb',
  'seasick', 'pickpocket', 'traffic jam', 'treasure map', 'parallel parking', 'pillow fight', 'ghostwriter', 'avalanche',
  'catnap', 'sword swallower', 'lawnmower', 'roller coaster',
];

const GEN_Z: WordPack = {
  id: 'genz',
  label: 'Gen Z',
  words: [
    'AirPods', 'Crocs', 'boba', 'TikTok', 'Labubu', 'matcha', 'Roblox', 'BeReal', 'doomscrolling', 'ghosting', 'rizz',
    'NPC', 'mewing', 'Skibidi', 'selfie', 'livestream', 'podcast', 'influencer', 'Minecraft', 'Fortnite',
    'Discord', 'Spotify', 'Snapchat',
  ],
};

const HOLIDAYS: WordPack = {
  id: 'holidays',
  label: 'Holidays',
  words: [
    'Christmas tree', 'Santa hat', 'mistletoe', 'candy cane', 'stocking', 'gift', 'reindeer', 'snowman', 'gingerbread',
    'ornament', 'wreath', 'sleigh', 'elf hat', 'jingle bells', 'fireplace', 'pumpkin', 'ghost', 'witch hat',
    'bat', 'candy corn', 'treat bag', 'Easter egg', 'Easter bunny', 'Easter basket', 'turkey',
    'pumpkin pie', 'Pilgrim hat', 'fireworks', 'American flag', 'top hat', 'heart balloon',
    'chocolates', 'Cupid arrow', 'love letter', 'shamrock', 'gold pot', 'party hat', 'confetti',
    'ball drop', 'countdown clock', 'birthday cake', 'party horn', 'graduation cap', 'menorah', 'dreidel',
  ],
};

const LANDMARKS: WordPack = {
  id: 'landmarks',
  label: 'American landmarks',
  words: [
    'Mount Rushmore', 'Statue of Liberty', 'Golden Gate', 'White House', 'Liberty Bell', 'Gateway Arch',
    'Space Needle', 'Hollywood sign', 'Grand Canyon', 'Niagara Falls', 'Brooklyn Bridge', 'Las Vegas',
    'Times Square', 'Disney castle', 'Pentagon', 'Mount Everest', 'Eiffel Tower', 'Pyramids', 'Big Ben',
    'Great Wall', 'Taj Mahal', 'Colosseum', 'Stonehenge', 'Mount Fuji', 'Sphinx', 'Sydney Opera',
    'London Eye', 'Route 66',
  ],
};

const LOGOS: WordPack = {
  id: 'logos',
  label: 'Logos and icons',
  words: [
    'Instagram logo', 'Twitter bird', 'Apple logo', 'Nike swoosh', 'McDonald’s arches', 'Target logo', 'Starbucks cup',
    'YouTube logo', 'Snapchat ghost', 'Wi-Fi symbol', 'Bluetooth symbol', 'Netflix N', 'Google G', 'Olympic rings',
    'peace sign', 'recycling', 'battery icon', 'thumbs up', 'heart emoji', 'smiley face', 'play button', 'pause button',
    'power button', 'magnifying glass', 'shopping cart', 'location pin', 'gear icon', 'trash can', 'mail icon',
    'camera icon', 'music note', 'padlock', 'Pepsi logo', 'Mercedes logo', 'Shell logo', 'Pac-Man',
  ],
};

export const SKETCH_PACKS: WordPack[] = [
  EVERYDAY, SCENES, HOLIDAYS, LANDMARKS, LOGOS, GEN_Z, ...PACKS.filter((pack) => sketchPackId(pack.id) === pack.id), SHARED_MOMENTS,
];

/**
 * How hard a prompt is to draw: 1 easy (around the house, simple 1-word shapes), 2 medium, 3 hard
 * (scenes and multi-part concepts). A game climbs from 1 to 3 and eases off when nobody gets it.
 */
export type Tier = 1 | 2 | 3;
const EASY = new Set([
  ...EVERYDAY.words,
  ...HOME_EASY,
  ...DECK_SIMPLE,
  // Crisp starter drawings across every themed pack so early rounds are always fun & approachable.
  'hot dog', 'burger', 'ribs', 'watermelon', 'lemonade', 'spatula', 'red cup', 'picnic table', 'kiddie pool',
  'fire pit', 'corn cob', 'paper cup', 'mustard', 'marshmallow', 'ice bucket', 'lawn chair', 'sparklers',
  'bbq grill', 'picnic basket', 'cornhole', 'folding chairs',
  'Game Boy', 'flip phone', 'boombox', 'yo-yo', 'bucket hat', 'lava lamp', 'rollerblades', 'fanny pack',
  'joystick', 'arcade', 'troll doll', 'glow stick', 'beanbag', 'slime',
  'AirPods', 'drone', 'tablet', 'latte', 'laptop', 'earbuds', 'headphones', 'webcam', 'tripod', 'scooter',
  'smartwatch', 'selfie stick', 'air fryer', 'ring light', 'emoji', 'hashtag', 'VR headset', 'hoverboard',
  'Pyramids', 'Big Ben', 'Eiffel Tower', 'White House', 'Liberty Bell', 'Gateway Arch', 'Space Needle', 'Sphinx',
  'Christmas tree', 'Santa hat', 'snowman', 'wreath', 'sleigh', 'ghost', 'witch hat', 'turkey', 'fireworks',
  'Apple logo', 'Nike swoosh', 'peace sign', 'thumbs up', 'smiley face', 'play button', 'music note', 'Pac-Man',
  'sneakers', 'jersey', 'lipstick', 'barber pole', 'porch swing', 'rocking chair', 'fire hydrant', 'bonnet',
].map((w) => promptKey(w)));
const HARD = new Set([
  ...DECK_MEDIUM,
  'Mount Rushmore', 'Grand Canyon', 'Pentagon', 'Times Square', 'Great Wall', 'Colosseum', 'Sydney Opera',
  'Mercedes logo', 'Shell logo', 'sewing machine', 'typewriter', 'vending machine', 'cash register', 'roller coaster',
  'Ferris wheel', 'carousel', 'stethoscope', 'microscope', 'accordion', 'bagpipes', 'covered wagon', 'drawbridge',
].map((w) => promptKey(w)));
export function tierOf(word: string): Tier {
  const key = promptKey(word);
  if (HARD.has(key) || word.trim().split(/\s+/).length >= 3) return 3;
  if (EASY.has(key)) return 1;
  return 2;
}

/**
 * Other answers that count, keyed by the prompt as written. Case, spaces,
 * articles and simple plurals are already ignored when matching.
 */
export const ALIASES: Record<string, string[]> = {
  umbrella: ['parasol', 'brolly'],
  'roller skates': ['skates', 'roller skate'],
  backpack: ['bookbag', 'rucksack', 'knapsack', 'school bag'],
  'water bottle': ['bottle', 'drink bottle'],
  'light bulb': ['bulb', 'lightbulb'],
  glasses: ['spectacles', 'eyeglasses'],
  bicycle: ['bike'],
  violin: ['fiddle'],
  airplane: ['plane', 'aeroplane', 'jet'],
  sailboat: ['boat', 'sailing boat'],
  rocket: ['rocket ship', 'spaceship'],
  'hot air balloon': ['air balloon'],
  car: ['automobile'],
  mailbox: ['postbox', 'letterbox', 'mail box'],
  bucket: ['pail'],
  'stop sign': ['stop'],
  sandcastle: ['sand castle'],
  gift: ['present'],
  house: ['home'],
  flashlight: ['torch'],
  teapot: ['kettle'],
  campfire: ['bonfire', 'fire'],
  flower: ['rose', 'tulip', 'daisy'],
  rabbit: ['bunny'],
  cat: ['kitty', 'kitten'],
  dog: ['puppy'],
  turtle: ['tortoise'],
  frog: ['toad'],
  bee: ['bumblebee'],
  ladybug: ['ladybird'],
  dinosaur: ['dino', 't rex'],
  starfish: ['sea star'],
  'ice cream cone': ['ice cream', 'cone'],
  pizza: ['pizza slice', 'slice of pizza'],
  'dog on a skateboard': ['skateboarding dog', 'dog skateboarding'],
  'penguin with a scarf': ['penguin in a scarf', 'penguin wearing a scarf'],
  'raccoon in a trash can': ['raccoon in a garbage can', 'raccoon in a bin', 'raccoon in the trash'],
  'fish in a bowl': ['goldfish bowl', 'fishbowl'],
  'spider on a web': ['spider web', 'spiderweb'],
  'water balloons': ['water balloon'],
  pager: ['beeper'],
  'pirate ship': ['pirate boat', 'ship'],
  'traffic light': ['stoplight', 'traffic signal'],
  'snow globe': ['snowglobe'],
  'treasure chest': ['treasure', 'chest'],
  binoculars: ['field glasses'],
  'fishing rod': ['fishing pole', 'rod'],
  'birthday cake': ['cake'],
  'shark wearing sunglasses': ['shark with sunglasses', 'shark in sunglasses'],
  'ghost riding a bike': ['ghost on a bike', 'ghost biking'],
};

export const MIX_ID = 'mix';
export const CUSTOM_ID = 'custom';

/** Lower case, letters and digits only, no "a", "an" or "the", so "The Walkman!" matches "walkman" and "cat in box" matches "cat in a box". */
export function normalize(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[’']/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\b(the|a|an)\b/g, ' ')
    .replace(/\s+/g, '');
}

export function promptKey(text: string): string {
  return normalize(text) || text.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function uniquePrompts(words: readonly string[]): string[] {
  const byKey = new Map<string, string>();
  for (const raw of words) {
    const word = raw.trim();
    if (word && !byKey.has(promptKey(word))) byKey.set(promptKey(word), word);
  }
  return [...byKey.values()];
}

export function wordsFor(packId: string, custom: string[] = []): string[] {
  if (packId === CUSTOM_ID) return custom;
  // Everyday things starts with the easy household words too.
  if (packId === EVERYDAY_ID) {
    return uniquePrompts([...HOME_EASY, ...DECK_SIMPLE, ...EVERYDAY.words, ...DECK_EASY, ...DECK_MEDIUM, ...(EXTRA_SKETCH_WORDS[EVERYDAY_ID] ?? [])]);
  }
  const fromPack = (pack: WordPack) => [
    // The owner chose every Gen Z word, so none is filtered out as hard to draw.
    ...(pack.id === GEN_Z.id ? pack.words : pack.words.filter((word) => !HARD_TO_DRAW.has(word))),
    ...(EXTRA_SKETCH_WORDS[pack.id] ?? []),
  ];
  if (packId === MIX_ID) return uniquePrompts(SKETCH_PACKS.flatMap(fromPack));
  const pack = SKETCH_PACKS.find((entry) => entry.id === sketchPackId(packId));
  return pack ? fromPack(pack) : [];
}

/** Human-readable theme name shown to both drawer and guessers during play. */
export function sketchThemeLabel(packId: string | undefined): string {
  const id = sketchPackId(packId) ?? EVERYDAY_ID;
  if (id === CUSTOM_ID) return 'Custom words';
  if (id === MIX_ID) return 'Everything mixed';
  return SKETCH_PACKS.find((entry) => entry.id === id)?.label ?? EVERYDAY.label;
}

/** Splits typed custom words: one per line or comma-separated. */
export function parseCustomWords(text: string): string[] {
  return uniquePrompts(text.split(/[\n,]/).map((word) => word.trim()).filter((word) => word.length <= 40));
}
