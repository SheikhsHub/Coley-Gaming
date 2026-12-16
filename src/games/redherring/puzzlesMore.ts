/**
 * Sixty more Red Herring puzzles (RH-031 to RH-090), written for the Daily list.
 *
 * Each puzzle is four Links. One Link also takes a word that really belongs to another
 * Link (its `also`): that is the Red Herring. The four tempting words (three of the Link,
 * plus the borrowed one) can never be completed, because the Link the word truly belongs to
 * cannot finish without it. `cats` (below) lists every group of words that is a valid Link,
 * so a test can count the ways to split the sixteen words: it must be exactly one.
 *
 * Links: [title, "FOUR WORDS", optional word borrowed from another Link].
 */
import type { RhPuzzle } from './puzzles';

export type LinkSpec = [title: string, words: string, also?: string];
export interface MoreSpec {
  title: string;
  level: 1 | 2 | 3;
  links: [LinkSpec, LinkSpec, LinkSpec, LinkSpec];
}

const P = (title: string, level: 1 | 2 | 3, ...links: LinkSpec[]): MoreSpec => ({ title, level, links: links as MoreSpec['links'] });

export const MORE_SPECS: MoreSpec[] = [
  // ---- Apprentice (RH-031 to RH-050)
  P('Fruit Stand', 1, ['Fruits', 'APPLE GRAPE PEACH MANGO', 'ORANGE'], ['Colours', 'ORANGE PURPLE YELLOW BROWN'], ['Farm Animals', 'HORSE SHEEP GOAT DUCK'], ['Kitchen Tools', 'SPOON WHISK LADLE GRATER']),
  P('Zoo Day', 1, ['Pets', 'HAMSTER RABBIT PARROT KITTEN', 'MOUSE'], ['Computer Gear', 'MOUSE KEYBOARD MONITOR PRINTER'], ['Big Animals', 'ELEPHANT GIRAFFE HIPPO RHINO'], ['Sea Creatures', 'WHALE SHARK DOLPHIN OCTOPUS']),
  P('By the Water', 1, ['Riverside', 'STREAM BRIDGE PEBBLE REED', 'BANK'], ['Money Matters', 'BANK COIN WALLET RECEIPT'], ['Weather', 'RAIN SNOW FOG HAIL'], ['Beach Day', 'TOWEL SANDCASTLE SEASHELL SUNSCREEN']),
  P('Sports Gear', 1, ['Baseball', 'GLOVE HELMET BASE UMPIRE', 'BAT'], ['Night Fliers', 'BAT OWL MOTH FIREFLY'], ['Swimming', 'GOGGLES FLIPPERS SNORKEL LANE'], ['Hot Drinks', 'COCOA TEA COFFEE CIDER']),
  P('Four Seasons', 1, ['Bouncy Things', 'TRAMPOLINE SLINKY POGO KANGAROO', 'SPRING'], ['Seasons', 'WINTER SUMMER AUTUMN SPRING'], ['Winter Wear', 'SCARF MITTENS BOOTS PARKA'], ['Bakery', 'BREAD MUFFIN BAGEL DONUT']),
  P('Garden Party', 1, ['Flowers', 'ROSE TULIP DAISY LILY', 'VIOLET'], ['Rainbow Colours', 'RED BLUE VIOLET INDIGO'], ['Insects', 'ANT BEE BEETLE MOTH'], ['Garden Tools', 'SHOVEL HOSE RAKE TROWEL']),
  P('Pizza Night', 1, ['Pizza Toppings', 'OLIVE CHEESE MUSHROOM ONION', 'PEPPER'], ['Spices', 'PEPPER CINNAMON NUTMEG GINGER'], ['Desserts', 'COOKIE BROWNIE PUDDING CUPCAKE'], ['Drinks', 'MILK JUICE SODA LEMONADE']),
  P('Road Trip', 1, ['Car Parts', 'ENGINE BRAKE WINDSHIELD STEERING', 'TRUNK'], ['Elephant Parts', 'TUSK EAR TRUNK TAIL'], ['Kitchen Appliances', 'TOASTER BLENDER MICROWAVE OVEN'], ['Bedroom', 'PILLOW BLANKET MATTRESS SHEET']),
  P('Music Class', 1, ['Instruments', 'PIANO FLUTE DRUM VIOLIN', 'BASS'], ['Fish', 'BASS TROUT SALMON TUNA'], ['Dances', 'WALTZ TANGO BALLET SALSA'], ['Singing', 'CHOIR SOLO DUET CHORUS']),
  P('Space Trip', 1, ['Metals', 'IRON GOLD COPPER SILVER', 'MERCURY'], ['Planets', 'MARS VENUS MERCURY SATURN'], ['Space Vehicles', 'ROCKET SHUTTLE SATELLITE PROBE'], ['Gems', 'RUBY EMERALD OPAL TOPAZ']),
  P('Dinner Time', 1, ['Dried Fruits', 'RAISIN PRUNE FIG APRICOT', 'DATE'], ['Calendar Words', 'DATE MONTH WEEK YEAR'], ['Dishes', 'PLATE BOWL SAUCER PLATTER'], ['Breakfast', 'PANCAKE WAFFLE OMELET TOAST']),
  P('Pets and Vets', 1, ['Tree Parts', 'ROOT BRANCH LEAF TWIG', 'BARK'], ['Dog Tricks', 'BARK FETCH ROLLOVER SHAKE'], ['Pet Treats', 'KIBBLE BONE HAY CATNIP'], ['Birds', 'ROBIN SPARROW EAGLE PIGEON']),
  P('Camping Trip', 1, ['Camp Gear', 'TENT LANTERN COMPASS CANTEEN', 'MATCH'], ['Sports Events', 'MATCH TOURNAMENT RACE FINAL'], ['Campfire Treats', 'SMORES MARSHMALLOW HOTDOG JERKY'], ['Forest Animals', 'DEER BEAR RACCOON SKUNK']),
  P('Spin the Globe', 1, ['Countries', 'CANADA MEXICO BRAZIL JAPAN', 'AUSTRALIA'], ['Continents', 'AFRICA ASIA EUROPE AUSTRALIA'], ['Oceans', 'PACIFIC ATLANTIC INDIAN ARCTIC'], ['Map Tools', 'COMPASS GLOBE ATLAS LEGEND']),
  P('Rainy Day', 1, ['Golf', 'IRON PUTTER DRIVER WEDGE', 'CLUB'], ['Card Suits', 'HEART DIAMOND SPADE CLUB'], ['Board Games', 'CHESS CHECKERS MONOPOLY SCRABBLE'], ['Crafts', 'SCISSORS GLUE GLITTER YARN']),
  P('Birthday Bash', 1, ['Birthday', 'BALLOON CANDLE STREAMER CONFETTI', 'CARD'], ['Mail', 'CARD LETTER STAMP PARCEL'], ['Candy', 'LOLLIPOP GUMDROP TOFFEE LICORICE'], ['Ice Cream', 'SUNDAE SPRINKLES WAFER SCOOP']),
  P('Toolbox Storm', 1, ['Toolbox', 'HAMMER SCREW WASHER DRILL', 'BOLT'], ['Storm Sights', 'THUNDER LIGHTNING BOLT CLOUD'], ['Parts of the Hand', 'THUMB PALM KNUCKLE WRIST'], ['Trees', 'OAK MAPLE PINE BIRCH']),
  P('Snack Attack', 1, ['Snacks', 'PRETZEL POPCORN CRACKER PEANUTS', 'CHIP'], ['Computer Parts', 'CHIP SCREEN DISK BATTERY'], ['Sandwich Fillings', 'HAM TURKEY LETTUCE TOMATO'], ['Frozen Treats', 'POPSICLE SORBET GELATO FROYO']),
  P('Under the Sea', 1, ['Sea Mammals', 'WHALE DOLPHIN WALRUS OTTER', 'SEAL'], ['Close It', 'SEAL LOCK LATCH ZIPPER'], ['Shellfish', 'CRAB SHRIMP LOBSTER CLAM'], ['Shoreline', 'DUNE TIDE WAVE SHORE']),
  P('Neighbourhood', 1, ['Timekeepers', 'CLOCK TIMER SUNDIAL HOURGLASS', 'WATCH'], ['Ways to Look', 'WATCH STARE PEEK GLANCE'], ['Buildings', 'SCHOOL LIBRARY HOSPITAL MUSEUM'], ['Helpers', 'DOCTOR TEACHER FIREFIGHTER BAKER']),

  // ---- Tactician (RH-051 to RH-070)
  P('Ball Games', 2, ['Before BALL', 'BASE FOOT BASKET SNOW', 'FIRE'], ['Before FLY', 'FIRE FRUIT HOUSE MAY'], ['Before FISH', 'GOLD STAR CAT SWORD'], ['Before BOX', 'MAIL LUNCH TOOL SAND']),
  P('Cartoon Pals', 2, ['Disney Friends', 'MICKEY MINNIE DONALD GOOFY', 'PLUTO'], ['Famous Dogs', 'SNOOPY ODIE SCOOBY PLUTO'], ['Famous Bears', 'POOH YOGI BALOO PADDINGTON'], ['Famous Pigs', 'PORKY BABE PEPPA WILBUR']),
  P('Bright Ideas', 2, ['Before LIGHT', 'SUN MOON FLASH SPOT', 'HEAD'], ['Before BOARD', 'HEAD SKATE SURF CHALK'], ['Before BOOK', 'NOTE COOK SCRAP TEXT'], ['Before BERRY', 'STRAW RASP CRAN GOOSE']),
  P('Man and Cake', 2, ['Before MAN', 'SNOW BAT SPIDER POST', 'SAND'], ['Before PAPER', 'SCRAP WALL SAND TISSUE'], ['Before CAKE', 'PAN CUP CHEESE FRUIT'], ['Before ROOM', 'BED BATH LIVING CLASS']),
  P('Home Work', 2, ['Before WORK', 'HOME TEAM FRAME ART', 'HOUSE'], ['Before BOAT', 'HOUSE SPEED ROW SAIL'], ['Before TIME', 'BED NIGHT SUMMER LUNCH'], ['Before STONE', 'LIME MILE GEM BIRTH']),
  P('Cape and Mask', 2, ['Superheroes', 'SUPERMAN BATMAN SPIDERMAN HULK', 'ROBIN'], ['Backyard Birds', 'ROBIN SPARROW FINCH WREN'], ['Cartoon Cats', 'GARFIELD FELIX SYLVESTER TOM'], ['Pasta', 'SPAGHETTI LASAGNA RAVIOLI PENNE']),
  P('Shape Up', 2, ['Shapes', 'CIRCLE SQUARE TRIANGLE OVAL', 'STAR'], ['Night Sky', 'STAR MOON COMET PLANET'], ['Money', 'DOLLAR EURO POUND PESO'], ['Fabric Patterns', 'STRIPES PLAID POLKADOT CHECK']),
  P('Backyard Cookout', 2, ['Ways to Cook', 'BOIL FRY BAKE ROAST', 'GRILL'], ['Cookout Gear', 'GRILL TONGS CHARCOAL COOLER'], ['Condiments', 'KETCHUP MUSTARD RELISH MAYO'], ['Cutlery', 'KNIFE FORK SPOON CHOPSTICKS']),
  P('Alpha to Omega', 2, ['Greek Letters', 'ALPHA BETA GAMMA SIGMA', 'DELTA'], ['Airlines', 'DELTA UNITED SOUTHWEST JETBLUE'], ['Ice Cream Flavours', 'VANILLA CHOCOLATE MINT STRAWBERRY'], ['Parts of a House', 'KITCHEN GARAGE ATTIC CELLAR']),
  P('Falling Mills', 2, ['Before FALL', 'RAIN SNOW NIGHT LAND', 'WIND'], ['Before MILL', 'WIND PAPER SAW TREAD'], ['Before WORM', 'EARTH GLOW SILK TAPE'], ['Before CASE', 'BRIEF SUIT PILLOW STAIR']),
  P('Ring Around', 2, ['Before RING', 'EAR BOXING KEY BULL', 'FINGER'], ['Before PRINT', 'FOOT FINGER BLUE NEWS'], ['Before BELL', 'DOOR DUMB BAR COW'], ['Before NECK', 'BOTTLE TURTLE RED LEATHER']),
  P('Shells and Seas', 2, ['Before SHELL', 'EGG NUT TURTLE CLAM', 'SEA'], ['Before FOOD', 'SEA FAST JUNK PET'], ['Before BREAD', 'GINGER SHORT CORN FLAT'], ['Before POT', 'TEA FLOWER HOT JACK']),
  P('Trapped', 2, ['Before TRAP', 'MOUSE SPEED BOOBY TOURIST', 'SAND'], ['Before BOX', 'SAND MAIL TOOL LUNCH'], ['Pie Flavours', 'APPLE PUMPKIN CHERRY PECAN'], ['Clouds', 'CIRRUS CUMULUS STRATUS NIMBUS']),
  P('Royal Visit', 2, ['Royal Things', 'THRONE SCEPTER CASTLE PALACE', 'CROWN'], ['Dentist Visit', 'CROWN FILLING BRACES CAVITY'], ['Card Games', 'POKER RUMMY HEARTS CANASTA'], ['Tall Structures', 'DAM TUNNEL TOWER LIGHTHOUSE']),
  P('Shoe Shop', 2, ['Shoe Parts', 'LACE HEEL TONGUE ARCH', 'SOLE'], ['Fish', 'SOLE COD HADDOCK HERRING'], ['Arm Parts', 'ELBOW WRIST FOREARM BICEP'], ['Breads', 'RYE PITA NAAN SOURDOUGH']),
  P('Ship Shape', 2, ['Ship Parts', 'MAST SAIL ANCHOR HULL', 'DECK'], ['Card Items', 'DECK SUIT TRUMP JOKER'], ['Gymnastics', 'BEAM VAULT FLOOR RINGS'], ['Cheeses', 'CHEDDAR BRIE GOUDA SWISS']),
  P('Flower Power', 2, ['Before FLOWER', 'SUN CORN CAULI WALL', 'WILD'], ['Before FIRE', 'CAMP BON GUN WILD'], ['Before BIRD', 'BLUE BLACK HUMMING MOCKING'], ['Before HOUSE', 'GREEN LIGHT DOG TREE']),
  P('Station Call', 2, ['Fire Station', 'LADDER SIREN HYDRANT DALMATIAN', 'HOSE'], ['Garden Gear', 'HOSE SPRINKLER WHEELBARROW TROWEL'], ['Police', 'BADGE HANDCUFFS WHISTLE PATROL'], ['Hospital', 'NURSE STRETCHER BANDAGE SYRINGE']),
  P('Brush Strokes', 2, ['Hair Salon', 'COMB SHAMPOO MIRROR DRYER', 'BRUSH'], ['Painting', 'BRUSH EASEL PALETTE CANVAS'], ['Bathroom', 'TOWEL SOAP TUB SINK'], ['Sewing', 'NEEDLE THREAD THIMBLE BUTTON']),
  P('Picture This', 2, ['Camera', 'LENS TRIPOD SHUTTER PHOTO', 'FLASH'], ['Storm', 'THUNDER LIGHTNING FLASH HURRICANE'], ['Measuring', 'RULER SCALE TAPE GAUGE'], ['Frozen', 'ICICLE FROST SLEET GLACIER']),

  // ---- Grandmaster (RH-071 to RH-090)
  P('Hidden Depths', 3, ['Hidden Body Parts', 'CHARM CHINA SHIP LEGEND', 'BEARD'], ['Hidden Animals', 'COWARD BEARD RATIO PLANT'], ['Hidden Numbers', 'STONE TENT WEIGHT PHONE'], ['Hidden Colours', 'HUNDRED TANGLE STEALTH MARIGOLD']),
  P('Mirror Words', 3, ['Palindromes', 'LEVEL RADAR CIVIC ROTOR', 'KAYAK'], ['Boats', 'KAYAK CANOE YACHT FERRY'], ['Fabrics', 'COTTON SILK WOOL LINEN'], ['Times of Day', 'DAWN DUSK TWILIGHT MIDNIGHT']),
  P('Crack and Break', 3, ['Things you Crack', 'EGG JOKE KNUCKLE WHIP', 'CODE'], ['Things you Break', 'RECORD PROMISE SILENCE CODE'], ['Things you Set', 'TABLE ALARM SAIL TRAP'], ['Things you Cast', 'SPELL VOTE SHADOW NET']),
  P('Say the Letter', 3, ['Sounds Like a Letter', 'SEA EYE WHY QUEUE', 'BEE'], ['Insects', 'BEE FLEA MOTH GNAT'], ['Kitchenware', 'FORK PAN POT LID'], ['Weather', 'RAIN HAIL SLEET FOG']),
  P('Word Detective', 3, ['Hidden Body Parts', 'WASHING HIPPO CHEEKY PEARL', 'HEARTH'], ['Hidden Planets', 'HEARTH MARSHMALLOW PLUTONIC SATURNALIA'], ['Hidden Drinks', 'SCALE TWINE DRUM BEGIN'], ['Hidden Fish', 'DECODE STEEL RAYON CARPET']),
  P('Take Your Pick', 3, ['Things you Take', 'PHOTO CHANCE NAP SEAT', 'PICTURE'], ['Things you Draw', 'PICTURE CURTAINS CONCLUSION BLANK'], ['Things you Run', 'TAP ERRAND RACE BUSINESS'], ['Things you Make', 'BED WISH FRIEND MESS']),
  P('Catch and Hold', 3, ['Things you Catch', 'COLD BUS FISH FIREFLIES', 'BREATH'], ['Things you Hold', 'BREATH GRUDGE TONGUE HANDS'], ['Things you Spill', 'BEANS MILK JUICE TEA'], ['Things you Pay', 'ATTENTION RENT BILL VISIT']),
  P('Hole in One', 3, ['Before HOLE', 'KEY MOUSE MAN POT', 'BUTTON'], ['On a Shirt', 'BUTTON COLLAR SLEEVE CUFF'], ['Before WATCH', 'STOP BIRD WRIST NIGHT'], ['Before NUT', 'PEA CHEST COCO DOUGH']),
  P('Mouths and Beds', 3, ['Things with Mouths', 'CAVE BOTTLE VOLCANO JAR', 'RIVER'], ['Things with Beds', 'RIVER FLOWER HOSPITAL TRUCK'], ['Things with Teeth', 'COMB SAW ZIPPER GEAR'], ['Things with Eyes', 'NEEDLE POTATO HURRICANE PEACOCK']),
  P('Legs and Arms', 3, ['Things with Legs', 'TABLE TRIPOD PANTS JOURNEY', 'CHAIR'], ['Things with Arms', 'CHAIR SQUID ROBOT STARFISH'], ['Things with Wings', 'PLANE BIRD HOSPITAL THEATRE'], ['Things with Banks', 'PIGGY BLOOD FOOD SNOW']),
  P('Trunks and Rings', 3, ['Things with Trunks', 'ELEPHANT CAR SWIMMER LUGGAGE', 'TREE'], ['Things with Rings', 'TREE SATURN PHONE CIRCUS'], ['Things with Spines', 'BOOK CACTUS HEDGEHOG FISH'], ['Things with Shells', 'TURTLE SNAIL EGG NUT']),
  P('Rhyme Time', 3, ['Rhymes with BOAT', 'COAT NOTE VOTE THROAT', 'GOAT'], ['Farm Animals', 'GOAT HEN DONKEY SHEEP'], ['Rhymes with BLUE', 'SHOE KNEW FLU CREW'], ['Rhymes with BEE', 'KEY SEA TEA FLEA']),
  P('Rhyme Scheme', 3, ['Rhymes with FLOUR', 'SHOWER POWER HOUR SOUR', 'TOWER'], ['Tall Things', 'TOWER SKYSCRAPER LIGHTHOUSE CHIMNEY'], ['Rhymes with PEAR', 'CHAIR SQUARE STAIR WHERE'], ['Rhymes with SNOW', 'GLOW BELOW TOE ROW']),
  P('Silent Treatment', 3, ['Silent K', 'KNIFE KNEE KNOCK KNOT', 'KNIGHT'], ['Silent G', 'GNOME GNAT GNAW KNIGHT'], ['Silent W', 'WRIST WRITE WRONG WRECK'], ['Silent B', 'LAMB THUMB CLIMB COMB']),
  P('Shh, Quiet', 3, ['Silent P', 'PSYCHIC RECEIPT PSALM PNEUMONIA', 'CORPS'], ['Silent S', 'ISLAND AISLE DEBRIS CORPS'], ['Silent H', 'HONEST HOUR GHOST RHYME'], ['Silent T', 'CASTLE LISTEN WHISTLE FASTEN']),
  P('Suffix Hunt', 3, ['Before SHIP', 'FRIEND LEADER CHAMPION RELATION', 'KING'], ['Before DOM', 'FREE KING WIS DUKE'], ['Before HOOD', 'CHILD NEIGHBOR BROTHER FALSE'], ['Before NESS', 'KIND DARK SAD SOFT']),
  P('Without and With', 3, ['Before LESS', 'HOME WORTH TIME BREATH', 'CARE'], ['Before FUL', 'WONDER PLAY CARE BEAUTY'], ['Before ISH', 'FOOL BLUE PINK OWL'], ['Before MENT', 'AGREE AMUSE EXCITE ENJOY']),
  P('Wonder Lands', 3, ['Before LAND', 'HOME DREAM FATHER MAIN', 'WONDER'], ['Before FUL', 'WONDER JOY PEACE HOPE'], ['Before SCAPE', 'SEA CITY MOON SOUND'], ['Before MARK', 'BOOK WATER BENCH POST']),
  P('Ware and Where', 3, ['Before WARE', 'SILVER HARD SOFT GLASS', 'TEA'], ['Before BAG', 'SAND BEAN HAND TEA'], ['Before PHONE', 'CELL SMART PAY MEGA'], ['Before CASE', 'BRIEF SUIT PILLOW STAIR']),
  P('Air and Land', 3, ['Before LINE', 'HAIR DEAD COAST LIFE', 'AIR'], ['Before PORT', 'AIR PASS CAR SEA'], ['Before WAY', 'HIGH DOOR RAIL SUB'], ['Before WALK', 'SIDE CROSS MOON SLEEP']),
];

const WORD = /^[A-Z]+$/;
/** Every group of words that counts as a Link in puzzle `m`: each Link, with any borrowed word. */
export function catsOf(m: MoreSpec): string[][] {
  return m.links.map(([, w, also]) => [...w.split(' '), ...(also ? [also] : [])]);
}

export function build(m: MoreSpec, n: number): RhPuzzle {
  const links = m.links.map(([title, w]) => ({ title, words: w.split(' ') }));
  const baits = m.links.flatMap(([title, w, also]) => {
    if (!also) return [];
    const home = m.links.find(([, hw], i) => i !== m.links.findIndex(([t]) => t === title) && hw.split(' ').includes(also));
    return [{
      title,
      words: [...w.split(' ').slice(0, 3), also],
      why: `${also} fits ${title}, but ${home?.[0] ?? 'another Link'} cannot be finished without it.`,
    }];
  });
  const tiles = links.flatMap((l) => l.words).map((w) => ({ w }));
  void WORD;
  return { id: `RH-${String(n).padStart(3, '0')}`, title: m.title, level: m.level, links, baits, tiles };
}

export const RH_MORE: RhPuzzle[] = MORE_SPECS.map((m, i) => build(m, 31 + i));
