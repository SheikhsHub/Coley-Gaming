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
      'Game Boy', 'Tamagotchi', 'pager', 'Walkman', 'Blockbuster', 'dial-up internet', 'Super Soaker',
      'flip phone', 'boombox', 'cassette tape', 'VHS tape', 'floppy disk', 'Discman', 'Furby', 'Beanie Baby',
      'slap bracelet', 'scrunchie', 'overalls', 'Pokémon cards', 'Nintendo 64', 'Polaroid camera', 'lava lamp',
      'pogs', 'Etch A Sketch', "Rubik's Cube", 'rollerblades', 'Trapper Keeper', 'cordless phone',
      'answering machine', 'mixtape', 'bucket hat', 'windbreaker', 'Lite-Brite', 'Bop It', 'Easy-Bake Oven',
      'phone booth', 'butterfly clips', 'jelly sandals', 'TV on a cart', 'Gak', 'yo-yo', 'Hacky Sack',
      'Moon Shoes', 'beeper code', 'Tickle Me Elmo', 'frosted tips',
    ],
  },
  {
    id: 'cookout',
    label: 'Cookout and family',
    words: [
      'grandma', 'the uncle on the grill', 'the potato salad nobody trusts', 'folding chairs', "the kids' table",
      'cooler full of drinks', 'paper plates', 'foil pan', 'hot dog', 'burger', 'ribs', 'corn on the cob',
      'watermelon', 'baked beans', 'mac and cheese', 'sweet tea', 'lemonade', 'cornhole', 'water balloons',
      'sprinkler', 'bug spray', 'citronella candle', 'Bluetooth speaker', 'the DJ cousin', 'auntie with the camera',
      'plate to go wrapped in foil', 'lawn chair', 'charcoal bag', 'grill smoke', 'dominoes', 'red cup',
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
      'package on the porch', 'oat milk latte', 'avocado toast', 'fitness tracker', 'pickleball', 'dance trend',
      'voice note', 'screenshot', 'security code text', 'reusable water bottle', 'charging cable tangle', 'muted on Zoom',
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
      'spring break', 'hair appointment', 'mirror selfie', 'hair bonnet dryer', 'press-on nails', 'buzzer beater',
    ],
  },
  {
    id: 'jamaica',
    label: 'Jamaican yard',
    words: [
      'jerk chicken on a drum grill', 'ackee and saltfish', 'beef patty', 'bun and cheese', 'slamming a domino',
      'dutch pot', 'sorrel at Christmas', 'packed route taxi', 'Red Stripe', 'cricket', 'rice and peas',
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
      'Soul Train line', 'family reunion T-shirts', 'durag', 'hot comb on the stove', 'Sunday dinner',
      'HBCU marching band', 'Electric Slide', 'step show', 'church fan', 'church hat', 'choir robe', 'gospel choir',
      'collard greens', 'cornbread', 'sweet potato pie', 'peach cobbler', 'fried chicken', 'red velvet cake',
      'Double Dutch', 'block party', 'fire hydrant spray', 'ice cream truck', 'barbershop', 'record player',
      'afro pick', 'high-top fade', 'Juneteenth', 'kente stole', 'Cupid Shuffle', 'praise dance', 'potluck',
      'plastic-covered couch', 'candy dish', 'Easter speech', 'cocoa butter', 'satin pillowcase', 'deviled eggs',
      'drumline', 'graduation party', 'cookout spades game', 'grandma’s good china', 'pressed Sunday suit',
      'big family photo', 'bowl of grits',
    ],
  },
];

export const MIX_ID = 'mix';
export const CUSTOM_ID = 'custom';

export function wordsFor(packId: string, custom: string[] = []): string[] {
  if (packId === CUSTOM_ID) return custom;
  if (packId === MIX_ID) return [...new Set(PACKS.flatMap((p) => p.words))];
  return PACKS.find((p) => p.id === packId)?.words ?? [];
}

/** Splits typed custom words: one per line or comma-separated. */
export function parseCustomWords(text: string): string[] {
  return [...new Set(text.split(/[\n,]/).map((w) => w.trim()).filter((w) => w.length > 0 && w.length <= 40))];
}
