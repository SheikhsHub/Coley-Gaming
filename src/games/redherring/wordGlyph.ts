/**
 * Maps every Double Take tile word to a crisp line-art glyph from `GLYPHS`.
 *
 * - Anchor words with two meanings use their authored decoy glyph `t.g[0]` at rest
 *   (guaranteed never to spoil their true Link) and flip to `t.g[1]` when Revealed.
 * - Plain words resolve by literal word meaning (never by Link title, so icons
 *   never cluster by group or give away answers), with a clean editorial fallback.
 */
import { GLYPHS } from './glyphs';
import type { RhTile } from './puzzles';

const WORD_GROUPS: [string, string[]][] = [
  ['scales', ['SCALE', 'BALANCE', 'WEIGHT', 'OUNCE', 'POUND', 'GRAM', 'TON', 'RATIO', 'EQUITY', 'VERDICT', 'STATUTE']],
  ['flame', ['MATCH', 'FIRE', 'FLAME', 'EMBER', 'CANDLE', 'TOAST', 'ROAST', 'GRILL', 'BAKE', 'FRY', 'OVEN', 'HEARTH', 'VOLCANO', 'HOT', 'TINDER', 'FIREFIGHTER', 'LIGHT']],
  ['bat', ['BAT', 'WING', 'BUNT', 'PITCH', 'TACKLE', 'VOLLEY', 'PUTTER']],
  ['tree', ['BARK', 'OAK', 'PINE', 'BIRCH', 'MAPLE', 'TREE', 'BRANCH', 'ROOT', 'TWIG', 'TRUNK', 'PALM', 'WOOD', 'TIMBER', 'SAP']],
  ['bolt', ['CURRENT', 'VOLT', 'AMP', 'WATT', 'OHM', 'BOLT', 'LIGHTNING', 'THUNDER', 'SURGE', 'CHARGE', 'POWER', 'FUSE', 'ANODE', 'CATHODE', 'FLASH', 'ZAP']],
  ['hook', ['HOOK', 'LURE', 'ANCHOR', 'BAIT', 'FISHING']],
  ['crane', ['CRANE', 'HOIST', 'DOZER', 'RIG', 'TRUSS', 'BEAM', 'LADDER']],
  ['bird', ['EAGLE', 'ROBIN', 'SPARROW', 'OWL', 'PARROT', 'PEACOCK', 'HERON', 'EGRET', 'IBIS', 'STORK', 'WREN', 'FINCH', 'DUCK', 'GOOSE', 'HEN', 'TURKEY', 'PIGEON', 'HUMMING', 'MOCKING', 'BIRD', 'BEAK', 'TALON', 'PLUME', 'PLUMAGE', 'BOOBY', 'FEATHER', 'GIZZARD']],
  ['fish', ['FISH', 'SALMON', 'TUNA', 'TROUT', 'COD', 'PIKE', 'PERCH', 'HADDOCK', 'HERRING', 'BASS', 'SOLE', 'SHARK', 'WHALE', 'DOLPHIN', 'CRAB', 'LOBSTER', 'SHRIMP', 'CLAM', 'OCTOPUS', 'SQUID', 'STARFISH', 'OTTER', 'WALRUS', 'SEAL', 'TURTLE']],
  ['paw', ['BEAR', 'WOLF', 'DOG', 'CAT', 'KITTEN', 'DEER', 'ELK', 'MOOSE', 'GIRAFFE', 'ELEPHANT', 'RHINO', 'HIPPO', 'KANGAROO', 'RABBIT', 'RACCOON', 'SKUNK', 'HEDGEHOG', 'HAMSTER', 'MOUSE', 'GOAT', 'SHEEP', 'LAMB', 'COW', 'BULL', 'HORSE', 'DONKEY', 'LYNX', 'PIGGY', 'DALMATIAN', 'PET', 'PAW', 'TAIL', 'TUSK', 'KENNEL', 'KIBBLE', 'CATNIP', 'BALOO', 'SCOOBY', 'SNOOPY', 'ODIE', 'GARFIELD', 'FELIX', 'SYLVESTER', 'POOH', 'PADDINGTON', 'YOGI', 'WILBUR', 'PEPPA', 'PORKY', 'GOOFY', 'MICKEY', 'MINNIE', 'DONALD']],
  ['bug', ['ANT', 'BEE', 'BEETLE', 'MOTH', 'SPIDER', 'FLEA', 'GNAT', 'FIREFLY', 'FIREFLIES', 'SNAIL', 'SPIDERMAN']],
  ['leaf', ['SPRING', 'LEAF', 'BASIL', 'DILL', 'SAGE', 'THYME', 'MINT', 'CLOVER', 'LETTUCE', 'PEA', 'BEAN', 'BEANS', 'SEED', 'SPORE', 'PLANT', 'CACTUS', 'REED', 'HAY', 'GARDEN']],
  ['flower', ['DAISY', 'ROSE', 'LILY', 'TULIP', 'ORCHID', 'MARIGOLD', 'VIOLET', 'IRIS', 'FLOWER', 'BLOSSOM']],
  ['apple', ['APPLE', 'PEACH', 'PEAR', 'CHERRY', 'GRAPE', 'FIG', 'PRUNE', 'RAISIN', 'DATE', 'LIME', 'ORANGE', 'MANGO', 'APRICOT', 'STRAWBERRY', 'OLIVE', 'TOMATO', 'PUMPKIN', 'CORN', 'ONION', 'POTATO', 'CAULI', 'MUSHROOM', 'PEPPER', 'FRUIT', 'PEEL', 'CRAN']],
  ['cup', ['COFFEE', 'TEA', 'COCOA', 'CIDER', 'JUICE', 'SODA', 'LEMONADE', 'MILK', 'CUP', 'MUG', 'TUMBLER', 'GLASS', 'BOTTLE', 'CANTEEN', 'JAR', 'PITCHER', 'TAP', 'BREW']],
  ['utensils', ['BREAD', 'BAGEL', 'TOAST', 'WAFFLE', 'PANCAKE', 'MUFFIN', 'DONUT', 'PRETZEL', 'COOKIE', 'BROWNIE', 'CUPCAKE', 'CAKE', 'PUDDING', 'SORBET', 'GELATO', 'FROYO', 'SUNDAE', 'POPSICLE', 'LOLLIPOP', 'GUMDROP', 'TOFFEE', 'LICORICE', 'MARSHMALLOW', 'SMORES', 'CHOCOLATE', 'VANILLA', 'CINNAMON', 'NUTMEG', 'GINGER', 'KETCHUP', 'MUSTARD', 'MAYO', 'RELISH', 'SALSA', 'CHEESE', 'CHEDDAR', 'BRIE', 'GOUDA', 'SWISS', 'EGG', 'OMELET', 'HAM', 'JERKY', 'HOTDOG', 'LASAGNA', 'SPAGHETTI', 'RAVIOLI', 'PENNE', 'NAAN', 'PITA', 'RYE', 'SOURDOUGH', 'DOUGH', 'WAFER', 'CRACKER', 'POPCORN', 'PEANUTS', 'PECAN', 'NUT', 'FOOD', 'LUNCH', 'FORK', 'SPOON', 'KNIFE', 'CHOPSTICKS', 'LADLE', 'WHISK', 'TONGS', 'GRATER', 'PAN', 'POT', 'BOWL', 'PLATE', 'PLATTER', 'SAUCER', 'DISH', 'BLENDER', 'TOASTER', 'MICROWAVE', 'KITCHEN', 'COOK', 'BAKER', 'SERVE', 'SCOOP']],
  ['music', ['PIANO', 'VIOLIN', 'CELLO', 'HARP', 'FLUTE', 'OBOE', 'DRUM', 'CHORD', 'CHORUS', 'CHOIR', 'DUET', 'SOLO', 'OCTAVE', 'CLEF', 'TREBLE', 'TEMPO', 'TONE', 'NOTE', 'RHYME', 'JAZZ', 'BLUES', 'FUNK', 'SOUL', 'WALTZ', 'TANGO', 'BALLET', 'ENCORE', 'SOUND', 'VOLUME', 'MUTE', 'RECORD', 'WHISTLE', 'SIREN', 'MUSIC']],
  ['drum', ['DRUM', 'BEAT', 'RHYTHM', 'SHAKER', 'RALLY', 'BLITZ']],
  ['clock', ['CLOCK', 'WATCH', 'TIMER', 'HOUR', 'HOURGLASS', 'MINUTE', 'SECOND', 'TIME', 'ALARM', 'MIDNIGHT', 'DAWN', 'DUSK', 'TWILIGHT', 'NIGHT', 'SUNDIAL', 'DEADLINE', 'WEEK', 'MONTH', 'YEAR', 'EPOCH', 'AUTUMN', 'SUMMER', 'WINTER', 'MAY']],
  ['calendar', ['CALENDAR', 'EVENT', 'MEETING', 'HOLIDAY', 'BIRTH', 'DATE', 'SCHEDULE']],
  ['sun', ['SUN', 'SUNSCREEN', 'GLOW', 'SHADE', 'SHADOW', 'DAY', 'BRIGHT', 'SOLAR', 'LIGHT']],
  ['moon', ['MOON', 'DARK', 'SLEEP', 'NAP', 'DREAM', 'NIGHT']],
  ['star', ['STAR', 'COMET', 'NEBULA', 'PULSAR', 'QUASAR', 'SPARK', 'GLITTER', 'WONDER', 'MAGIC', 'WISH']],
  ['planet', ['PLANET', 'EARTH', 'MARS', 'VENUS', 'MERCURY', 'SATURN', 'PLUTO', 'EUROPA', 'TITAN', 'SPACE', 'SATELLITE', 'ORB', 'ORBIT']],
  ['rocket', ['ROCKET', 'SHUTTLE', 'JET', 'JETBLUE', 'DRONE', 'PROBE', 'LAUNCH', 'SPEED', 'ZOOM']],
  ['cloud', ['CLOUD', 'CIRRUS', 'CUMULUS', 'NIMBUS', 'STRATUS', 'FOG', 'WEATHER', 'AIR', 'WIND', 'STORM', 'HURRICANE', 'MONSOON', 'BLIZZARD', 'RAIN', 'SLEET', 'HAIL', 'FROST', 'ICICLE', 'SNOW', 'COLD']],
  ['wave', ['WAVE', 'TIDE', 'SWELL', 'DRIFT', 'SEA', 'OCEAN', 'ATLANTIC', 'PACIFIC', 'ARCTIC', 'INDIAN', 'RIVER', 'CREEK', 'STREAM', 'LAGOON', 'BAY', 'COAST', 'SHORE', 'DELTA', 'FJORD', 'AQUIFER', 'DAM', 'WELL', 'WATER', 'SURF', 'SWIMMER', 'SNORKEL', 'FLIPPERS', 'RINSE', 'WASH', 'SHOWER', 'BATH', 'TUB', 'SINK', 'GEYSER', 'GLACIER', 'POOL', 'DRIP', 'DROP']],
  ['mountain', ['MOUNT', 'SUMMIT', 'RIDGE', 'CRAG', 'CAVE', 'DUNE', 'SAND', 'ROCK', 'STONE', 'PEBBLE', 'FLINT', 'ISLAND', 'LAND', 'GROUND', 'CLIFF', 'DELTA']],
  ['globe', ['GLOBE', 'ATLAS', 'WORLD', 'AFRICA', 'ASIA', 'EUROPE', 'AUSTRALIA', 'CANADA', 'MEXICO', 'BRAZIL', 'JAPAN', 'CHINA', 'ARUBA', 'BALI', 'FIJI', 'MAUI', 'FLORIDA', 'CITY', 'TOURIST', 'JOURNEY', 'TRIP']],
  ['compass', ['COMPASS', 'NORTH', 'SOUTH', 'SOUTHWEST', 'DETOUR', 'LANE', 'ROAD', 'RAIL', 'BRIDGE', 'TUNNEL', 'PIER']],
  ['car', ['CAR', 'BUS', 'VAN', 'TRUCK', 'CAMPER', 'CARAVAN', 'TRAILER', 'RV', 'AXLE', 'BRAKE', 'ENGINE', 'STEERING', 'WINDSHIELD', 'TREAD', 'RIM', 'HYBRID', 'DRIVER', 'RACE', 'DERBY', 'TANDEM']],
  ['boat', ['SHIP', 'YACHT', 'FERRY', 'CANOE', 'KAYAK', 'SAIL', 'MAST', 'HULL', 'DECK', 'PORT', 'PIER', 'LIGHTHOUSE', 'WRECK', 'SUB']],
  ['plane', ['PLANE', 'UNITED', 'FLIGHT', 'WING', 'PILOT']],
  ['house', ['HOUSE', 'HOME', 'ATTIC', 'CELLAR', 'FLOOR', 'WALL', 'DOOR', 'CHIMNEY', 'GARAGE', 'CLOSET', 'STAIR', 'LIVING', 'HAVEN', 'SANCTUARY', 'REFUGE', 'MUSEUM', 'LIBRARY', 'SCHOOL', 'HOSPITAL', 'SKYSCRAPER', 'TOWER', 'PALACE', 'CASTLE', 'STAGE', 'THEATRE', 'CIRCUS', 'GRAVEYARD', 'TENT', 'CAMP']],
  ['castle', ['CASTLE', 'PALACE', 'THRONE', 'KING', 'DUKE', 'KNIGHT', 'SQUIRE', 'BISHOP', 'ROOK', 'PAWN', 'CROWN', 'SCEPTER', 'HERALD', 'JESTER', 'FOOL']],
  ['crown', ['CROWN', 'CHAMPION', 'TROPHY', 'MEDAL', 'LEADER', 'PRIZE', 'KING', 'ROYAL']],
  ['sword', ['SWORD', 'SHIELD', 'GUN', 'TARGET', 'ARROW', 'BOW', 'TRAP', 'PATROL', 'STEALTH', 'GUARD']],
  ['hammer', ['HAMMER', 'SAW', 'DRILL', 'CHISEL', 'AUGER', 'LATHE', 'RASP', 'FILE', 'SHOVEL', 'RAKE', 'HOE', 'TROWEL', 'TOOL', 'GEAR', 'PINION', 'ROTOR', 'TORQUE', 'SCREW', 'NAIL', 'BOLT', 'WEDGE', 'SHIM', 'STAPLE', 'CLIP', 'LATCH', 'HASP', 'HOIST', 'WHEELBARROW', 'IRON', 'PRESS']],
  ['scissors', ['SCISSORS', 'SHEARS', 'CLIPPER', 'CUT', 'TRIM', 'SPLIT', 'SLICE', 'MINCE']],
  ['key', ['KEY', 'KEYWAY', 'LOCK', 'PADLOCK', 'VAULT', 'CODE', 'DECODE', 'CIPHER', 'CLUE', 'ALIBI', 'PROOF', 'WITNESS', 'HANDCUFFS']],
  ['coin', ['COIN', 'DOLLAR', 'EURO', 'FRANC', 'PESO', 'YEN', 'STERLING', 'CASH', 'PAY', 'BANK', 'CHECKING', 'SAVINGS', 'ESCROW', 'TRUST', 'RENT', 'TRADE', 'YIELD', 'WORTH', 'GROSS', 'GAIN', 'SAVE', 'BUYIN', 'ANTE', 'WALLET', 'RECEIPT', 'BILL', 'TIP', 'CRYPTO', 'TOKEN']],
  ['gem', ['GEM', 'DIAMOND', 'EMERALD', 'RUBY', 'OPAL', 'PEARL', 'TOPAZ', 'GOLD', 'SILVER', 'BRONZE', 'PLATINUM', 'COPPER', 'PEWTER', 'TIN', 'STEEL', 'ALLOY', 'CHROME', 'CHARM', 'RING', 'RINGS']],
  ['cards', ['CARD', 'ACE', 'JACK', 'JOKER', 'CLUB', 'SPADE', 'HEARTS', 'FLUSH', 'POKER', 'RUMMY', 'CANASTA', 'BLUFF', 'CHECK', 'CALL', 'FOLD', 'PASS', 'PAIR', 'STRADDLE', 'DEAL', 'HAND', 'TRUMP', 'SUIT']],
  ['dice', ['DICE', 'DIE', 'CHANCE', 'MONOPOLY', 'SCRABBLE', 'CHECKERS', 'CHESS', 'TILE', 'BOARD', 'GAME', 'QUIZ', 'PLAY', 'TURN', 'ROLLOVER']],
  ['ball', ['HOOP', 'BACKBOARD', 'GOAL', 'GOLF', 'BOXING', 'SKATE', 'SWING', 'TRAMPOLINE', 'POGO', 'SLIDE', 'SLINKY', 'SPINNER', 'KITE', 'BALLOON', 'UMPIRE', 'ROOKIE', 'TEAM', 'TOURNAMENT']],
  ['shirt', ['SHIRT', 'COAT', 'PARKA', 'PANTS', 'SCARF', 'TIE', 'ASCOT', 'CRAVAT', 'BOLO', 'COLLAR', 'CUFF', 'SLEEVE', 'LAPEL', 'HEM', 'PLEAT', 'POCKET', 'BUTTON', 'ZIPPER', 'BUCKLE', 'STRAP', 'MITTENS', 'GLOVE', 'CAP', 'HELMET', 'LACE', 'SILK', 'WOOL', 'COTTON', 'LINEN', 'RAYON', 'LEATHER', 'PLAID', 'POLKADOT', 'STRIPES', 'CLOTH']],
  ['shoe', ['SHOE', 'BOOTS', 'HEEL', 'SOLE', 'FOOT', 'TOE', 'SOCK', 'TREAD']],
  ['glasses', ['GLASSES', 'GOGGLES', 'LENS', 'EYE', 'CORNEA', 'PUPIL', 'GLANCE', 'STARE', 'PEEK', 'FOCUS', 'BOKEH', 'SHUTTER', 'CAMERA', 'PHOTO', 'PICTURE', 'MIRROR', 'PRISM', 'ISO']],
  ['book', ['BOOK', 'BOOKMARK', 'TOME', 'CODEX', 'FOLIO', 'PAGE', 'PREFACE', 'INDEX', 'BYLINE', 'CLAUSE', 'COPY', 'TEXT', 'SCRIPT', 'NEWS', 'PAPER', 'PRESS', 'PRINT', 'PUBLISH', 'EDIT', 'WRITE', 'LETTER', 'MAIL', 'ENVELOPE', 'POST', 'POSTMARK', 'STAMP', 'PARCEL', 'NOTE', 'PROMPT', 'SPELL', 'RHYME', 'HISTORY', 'LEGEND', 'PSALM', 'STORY']],
  ['palette', ['ART', 'PALETTE', 'EASEL', 'CANVAS', 'BRUSH', 'CHALK', 'PAINT', 'HUE', 'TINT', 'CHROMA', 'RED', 'BLUE', 'GREEN', 'YELLOW', 'PINK', 'PURPLE', 'INDIGO', 'BLACK', 'DARK', 'NEON', 'FRAME', 'MASK', 'SCENE', 'PROPS', 'DIRECTOR']],
  ['phone', ['PHONE', 'SCREEN', 'MONITOR', 'KEYBOARD', 'MOUSE', 'DISK', 'SERVER', 'ROUTER', 'PROXY', 'CACHE', 'NODE', 'BUFFER', 'RADAR', 'PRINTER', 'GRID', 'BATTERY', 'MICRO', 'CHIP', 'ROBOT', 'SIGNAL', 'NETWORK']],
  ['pill', ['DOCTOR', 'NURSE', 'BANDAGE', 'SYRINGE', 'STRETCHER', 'FLU', 'PNEUMONIA', 'CAVITY', 'FILLING', 'BRACES', 'ENAMEL', 'HEART', 'BLOOD', 'VEIN', 'BONE', 'MARROW', 'SPINE', 'RIB', 'BICEP', 'TENDON', 'ELBOW', 'KNEE', 'WRIST', 'KNUCKLE', 'THUMB', 'FINGER', 'HANDS', 'EAR', 'HAIR', 'BEARD', 'THROAT', 'TONGUE', 'STOMACH', 'HEAD', 'BREATH', 'MITOSIS', 'NUCLEUS', 'MEMBRANE', 'CELL', 'SCUTE']],
  ['gift', ['GIFT', 'CONFETTI', 'STREAMER', 'BALLOON', 'PARTY', 'JOY', 'CHEER', 'AMUSE', 'JOKE', 'BEAUTY', 'PEACE', 'HOPE', 'FRIEND', 'COUPLE', 'FAMILY', 'FATHER', 'BROTHER', 'CHILD', 'BABE', 'NEIGHBOR', 'TEACHER', 'CREW']],
  ['bed', ['BED', 'COT', 'MATTRESS', 'PILLOW', 'BLANKET', 'SHEET', 'CURTAIN', 'CURTAINS', 'DRAPE', 'VALANCE', 'CARPET', 'CHAIR', 'BENCH', 'TABLE', 'STAND', 'SEAT', 'TOWEL', 'SOAP', 'SHAMPOO', 'COMB', 'TISSUE', 'SACK', 'BASKET', 'CHEST', 'LUGGAGE', 'RACK', 'TUB', 'WASHER', 'WASHING', 'DRYER', 'HOSE', 'SPRINKLER', 'HYDRANT', 'TARP', 'TAPE', 'GLUE', 'PASTE', 'PATCH', 'THREAD', 'TWINE', 'YARN', 'NEEDLE', 'THIMBLE', 'PIN', 'KNOT', 'PAPERCLIP', 'BINDER', 'RULER']],
];

// Build exact uppercase lookup table once.
const EXACT_MAP: Record<string, string> = {};
for (const [glyph, words] of WORD_GROUPS) {
  const safeGlyph = GLYPHS[glyph] ? glyph : 'spark';
  for (const w of words) {
    if (!EXACT_MAP[w]) EXACT_MAP[w] = safeGlyph;
  }
}

// Clean editorial fallback drawings for abstract words (never tied to Link categories).
const ABSTRACT_GLYPHS = ['spark', 'bookmark', 'tag', 'layers', 'shapes', 'scroll', 'compass', 'star', 'flag', 'gem', 'eye', 'puzzle'] as const;

function hashWord(w: string): number {
  let h = 2166136261;
  for (let i = 0; i < w.length; i++) {
    h ^= w.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Returns the line-art glyph id to draw on a Double Take tile:
 * - Revealed two-meaning tile: its flipped second-meaning glyph `t.g[1]`.
 * - Resting two-meaning tile: its decoy first-meaning glyph `t.g[0]`.
 * - Plain tile: a literal per-word drawing from `GLYPHS`, or a deterministic editorial mark.
 */
export function glyphForTile(tile: RhTile, revealed: boolean): string {
  if (revealed && tile.g?.[1] && GLYPHS[tile.g[1]]) return tile.g[1];
  if (tile.g?.[0] && GLYPHS[tile.g[0]]) return tile.g[0];
  const upper = tile.w.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (EXACT_MAP[upper]) return EXACT_MAP[upper]!;
  // Try singular form for simple plurals (e.g. BOOTS -> BOOT, CURTAINS -> CURTAIN).
  if (upper.endsWith('S') && EXACT_MAP[upper.slice(0, -1)]) return EXACT_MAP[upper.slice(0, -1)]!;
  // Fallback: direct glyph key match if the word itself is a glyph name.
  const lower = upper.toLowerCase();
  if (GLYPHS[lower]) return lower;
  return ABSTRACT_GLYPHS[hashWord(upper) % ABSTRACT_GLYPHS.length]!;
}
