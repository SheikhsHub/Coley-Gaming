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
    id: 'jamaica',
    label: 'Jamaican yard',
    words: [
      'jerk chicken', 'ackee and saltfish', 'beef patty', 'bun and cheese', 'slamming a domino',
      'dutch pot', 'sorrel', 'route taxi', 'Red Stripe', 'cricket', 'rice and peas',
      'fried dumpling', 'festival', 'bammy', 'oxtail', 'curry goat', 'escovitch fish', 'fried plantain', 'breadfruit',
      'coconut water', 'sugar cane', 'mango tree', 'hammock', 'sound system', 'Jamaican flag', 'Blue Mountains',
      'waterfall', 'beach', 'zinc fence', 'verandah', 'tamarind ball', 'grater cake', 'Scotch bonnet pepper',
      'coconut tree', 'callaloo', 'black cake', 'peanut porridge', 'sprinter pose', 'bobsled', 'market stall',
      'church hat', 'June plum', 'goat in the road', 'rum cake',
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
  'bowl of grits', 'deviled eggs', 'mac and cheese', 'baked beans', 'potato salad', 'sweet tea', 'ackee and saltfish',
  'bammy', 'callaloo', 'peanut porridge', 'escovitch fish', 'curry goat', 'oxtail', 'rice and peas', 'black cake',
  'rum cake', 'bun and cheese', 'festival', 'fried dumpling', 'grater cake', 'tamarind ball', 'sorrel', 'June plum',
  'Juneteenth', 'Easter speech', 'Electric Slide', 'Cupid Shuffle', 'praise dance', 'password', 'group chat', 'Wi-Fi',
  'influencer', 'binge-watching', 'working from home', 'all-nighter', 'roommate', 'spring break', 'hair appointment',
  'Ozempic', 'podcast', 'voice note', 'food delivery', 'edge control', 'crossover', 'Gak',
]);

/** Every Sketch It pack, default first. Imposter shares only the themed packs above. */
export const SKETCH_PACKS: WordPack[] = [EVERYDAY, SCENES, ...PACKS];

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
  'uncle at the grill': ['uncle on the grill', 'uncle grilling'],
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

export function wordsFor(packId: string, custom: string[] = []): string[] {
  if (packId === CUSTOM_ID) return custom;
  const drawable = (words: string[]) => words.filter((w) => !HARD_TO_DRAW.has(w));
  if (packId === MIX_ID) {
    // One copy of each prompt across packs, ignoring case ("Church hat" in two packs counts once).
    const seen = new Set<string>();
    return drawable(SKETCH_PACKS.flatMap((p) => p.words)).filter((w) => {
      const k = w.toLowerCase();
      return seen.has(k) ? false : (seen.add(k), true);
    });
  }
  return drawable(SKETCH_PACKS.find((p) => p.id === packId)?.words ?? []);
}

/** Splits typed custom words: one per line or comma-separated. */
export function parseCustomWords(text: string): string[] {
  return [...new Set(text.split(/[\n,]/).map((w) => w.trim()).filter((w) => w.length > 0 && w.length <= 40))];
}
