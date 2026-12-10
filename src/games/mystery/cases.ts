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

/** The family, who appear as suspects in every family case. A player with one of these names plays themselves. */
export const FAMILY = [
  "Dorian",
  "Niah",
  "Donyah",
  "Terry",
  "Shaheen",
  "Eli",
  "Grandma Yvonne",
  "Sheikh",
  "Cicero",
  "Nyala",
  "Kaden",
  "Nicky",
  "Phil",
] as const;
const fam = (notes: Record<(typeof FAMILY)[number], string>) =>
  FAMILY.map((name) => ({ name, note: notes[name] }));

const STORY_CASES: CaseFile[] = [
  {
    id: "cookout",
    title: "The Family Cookout",
    tagline: "The grill was hot. The family was hotter.",
    intro:
      "The whole family came out for the summer reunion: music in the yard, cards on the table, smoke from the grill. Just after the fireworks, Uncle Reggie — grill master, loan shark, keeper of the secret sauce recipe — was found dead. Nobody has left. Somebody in this family did it.",
    victim: "Uncle Reggie",
    victimNote:
      "Grill master for thirty years. Lent everybody money. Wrote it all down in a little red book that is now missing.",
    timeOfDeath: "around 9:40 pm, right after the fireworks",
    found:
      "Uncle Reggie was found face-down by the cooler, apron still on, tongs still in his hand.",
    places: [
      {
        name: "Grill",
        look: "Coals still glowing. A tray of half-done ribs nobody wants to touch now.",
        herrings: [
          "A burned hot dog bun with one bite out of it.",
          "An empty bottle of hot sauce, wiped clean of fingerprints — but it was always like that.",
        ],
      },
      {
        name: "Spades Table",
        look: "Cards scattered mid-hand. Somebody was about to win a book.",
        herrings: [
          "A scorecard where someone clearly cheated in round two.",
          "A sticky cup of red punch with lipstick on the rim.",
        ],
      },
      {
        name: "Kitchen",
        look: "Pots everywhere, foil on everything, a fan buzzing in the window.",
        herrings: [
          "A pan of mac and cheese with a suspicious crater in the middle.",
          "A recipe card in Grandma’s handwriting, torn in half.",
        ],
      },
      {
        name: "Garage",
        look: "Folding chairs, a deep freezer, and the smell of motor oil.",
        herrings: [
          "An open toolbox with one wrench missing — it has been missing since Easter.",
          "A cooler full of melted ice and one lonely soda.",
        ],
      },
      {
        name: "Front Porch",
        look: "A swing creaking in the breeze. Mosquito coils burning down.",
        herrings: [
          "A pair of sunglasses left on the swing.",
          "A phone face-down on the step, buzzing with a group chat.",
        ],
      },
      {
        name: "Pool",
        look: "The water is still. A pool noodle floats in a slow circle.",
        herrings: [
          "Wet footprints from a kid who was told to stay out of the pool.",
          "A towel with the price tag still on.",
        ],
      },
    ],
    personas: fam({
      Dorian: "Ran the music all day. Owes Reggie for the new speakers.",
      Niah: "Brought the potato salad. Has wanted the sauce recipe for years.",
      Donyah:
        "Asked Reggie for a loan last week. Got told no in front of everybody.",
      Terry:
        "Lost the grill job to Reggie years ago. Still brings his own tongs.",
      Shaheen:
        "Kept score at the spades table. Swears the scorecard was right.",
      Eli: "Was in charge of the fireworks. Had a perfect view of the yard.",
      "Grandma Yvonne": "Sees all. Says nothing. Until now.",
      Sheikh: "Said grace before the meal. Knows everybody’s business.",
      Cicero: "Showed up late with a mystery dish nobody asked for.",
      Nyala: "Watched the kids by the pool. Says nobody went near the garage.",
      Kaden: "Reggie caught them sneaking ribs off the grill. Twice.",
      Nicky:
        "Made the mac and cheese. Somebody dug a crater in it, and Nicky wants answers.",
      Phil: "Fixed the cooler this morning. Knows exactly what was in it.",
    }),
    weapons: [
      "cast-iron skillet",
      "grill tongs",
      "extension cord",
      "bag of charcoal",
      "folding chair",
      "cooler lid",
    ],
    motives: [
      "Reggie’s little red book showed they owed him more than they could ever pay back.",
      "Reggie was going to give the secret sauce recipe to someone else.",
      "Reggie knew a family secret and threatened to tell it at dinner.",
      "Reggie was selling the family house, and they would have lost everything.",
    ],
  },
  {
    id: "gallery",
    title: "Death at the Art Gallery",
    tagline: "The art was priceless. The collector, less so.",
    intro:
      "Opening night at the Ashford Gallery: champagne, a string quartet, and a new painting worth more than the building. During the toast the lights flickered. When they came back on, the collector Victor Lane was dead behind the velvet rope — and the painting was still on the wall. So why did he die?",
    victim: "Victor Lane",
    victimNote:
      "Famous collector. Made artists rich, then ruined them. Carried a ledger of fakes he planned to expose tonight.",
    timeOfDeath: "around 8:15 pm, during the toast",
    found:
      "Victor Lane lay behind the velvet rope, champagne flute shattered beside him, eyes on the painting.",
    places: [
      {
        name: "Main Hall",
        look: "White walls, one enormous canvas, a velvet rope that is now crooked.",
        herrings: [
          "A guest book where someone signed “Picasso”.",
          "A spilled tray of tiny crab cakes.",
        ],
      },
      {
        name: "Sculpture Garden",
        look: "Lanterns, marble figures, and a fountain with coins in it.",
        herrings: [
          "A coin in the fountain from a country that no longer exists.",
          "A broken statue finger — it broke years ago, the label says so.",
        ],
      },
      {
        name: "Artist Studio",
        look: "Turpentine smell, half-finished canvases, a radio playing jazz.",
        herrings: [
          "A sketch of the victim, with devil horns drawn on.",
          "A paint palette, still wet, in every colour but red.",
        ],
      },
      {
        name: "Gift Shop",
        look: "Postcards, tote bags, and a till left open.",
        herrings: [
          "A receipt for forty postcards of the same painting.",
          "A snow globe of the gallery, cracked.",
        ],
      },
      {
        name: "Rooftop Bar",
        look: "City lights and an abandoned DJ booth.",
        herrings: [
          "A business card for a private detective.",
          "Two glasses, one with ice still melting.",
        ],
      },
      {
        name: "Storage Vault",
        look: "Crates, bubble wrap, and a security camera that was unplugged.",
        herrings: [
          "A crate labelled FRAGILE that is completely empty.",
          "A forged certificate — for a painting nobody here owns.",
        ],
      },
    ],
    personas: fam({
      Dorian:
        "Painted the big canvas on the wall. Victor called it “wallpaper” in the paper.",
      Niah: "Runs the gallery. Owes Victor more than the building is worth.",
      Donyah:
        "Art history buff. Has whispered all night that the painting is fake.",
      Terry: "Working security tonight. Was not at the post during the toast.",
      Shaheen:
        "Victor’s assistant for one week. Already knows where the secrets are filed.",
      Eli: "Rival collector. Victor outbid them three times this year.",
      "Grandma Yvonne":
        "Bought a painting from Victor in 1975. It turned out to be a fake.",
      Sheikh:
        "Writes the reviews that make or break careers. Brought a notebook.",
      Cicero:
        "Young painter. Victor bought their first piece, then sold it cheap just to embarrass them.",
      Nyala: "Ran the gift shop till. It came up short tonight.",
      Kaden: "DJ at the rooftop bar. Left the booth right before the toast.",
      Nicky: "Catered the opening. Victor sent the crab cakes back.",
      Phil: "Moved crates in the storage vault all afternoon. The camera down there was unplugged.",
    }),
    weapons: [
      "marble bust",
      "poisoned champagne",
      "palette knife",
      "picture wire",
      "bronze award",
      "heavy frame",
    ],
    motives: [
      "Victor’s ledger proved they had sold a forgery.",
      "Victor was about to ruin their career in tomorrow’s paper.",
      "Victor had cut them out of a fortune in his will.",
      "Victor was blackmailing them over an old scandal.",
    ],
  },
  {
    id: "lounge",
    title: "Blackout at the Sullivan Lounge",
    tagline: "The band played on. One guest didn’t.",
    intro:
      "Friday night at the Sullivan Lounge: candles, a smoky trumpet, and a packed room. At the end of the second set the power cut out for ninety seconds. When the lights came back, club owner Lionel “Sugar” Banks was slumped at his own corner table. The doors were locked. The killer is still in the room.",
    victim: "Sugar Banks",
    victimNote:
      "Owned the club for twenty years. Sold it secretly last week. Told no one — or so he thought.",
    timeOfDeath: "around 11:30 pm, during the blackout",
    found:
      "Sugar Banks was slumped at his corner table, a lit cigar still burning in the ashtray.",
    places: [
      {
        name: "Stage",
        look: "Instruments abandoned mid-song. A spotlight stuck on an empty mic.",
        herrings: [
          "A set list with one song crossed out three times.",
          "A trumpet mute with gum stuck inside.",
        ],
      },
      {
        name: "Bar",
        look: "Rows of bottles, a register drawer hanging open.",
        herrings: [
          "A cocktail napkin with a phone number and a heart.",
          "A tip jar that is suddenly very full.",
        ],
      },
      {
        name: "Dressing Room",
        look: "Mirror lights, sequins, flowers from an admirer.",
        herrings: [
          "A bouquet with no card, just a pressed petal.",
          "Stage makeup in a shade nobody here wears.",
        ],
      },
      {
        name: "Back Office",
        look: "A safe, a ledger, and a photo of Sugar with a famous singer.",
        herrings: [
          "A bill from the electric company, three months overdue.",
          "A framed gold record — the frame is real, the record is not.",
        ],
      },
      {
        name: "Coat Check",
        look: "Racks of coats, a bell, and a ticket book.",
        herrings: [
          "A coat with a pocket full of sunflower seeds.",
          "A lost umbrella with initials that match no one.",
        ],
      },
      {
        name: "Alley Door",
        look: "Rain, a flickering bulb, and a fire exit propped open with a brick.",
        herrings: [
          "Cigarette butts — dozens, from many nights.",
          "A cat that refuses to explain itself.",
        ],
      },
    ],
    personas: fam({
      Dorian:
        "Trumpet player. Sugar fired them tonight, then hired them back an hour later.",
      Niah: "Headline singer. The contract ends Sunday.",
      Donyah: "Works coat check. Hears every whisper in the room.",
      Terry:
        "Regular at the corner table. Retired cop, still carries a notebook.",
      Shaheen: "Bartender. The register is short, and Shaheen knows it.",
      Eli: "Sound tech. Was standing by the fuse box when the lights died.",
      "Grandma Yvonne":
        "Danced here the night it opened. Says Sugar never deserved the place.",
      Sheikh: "The quiet buyer who signed the papers last week.",
      Cicero: "Piano player. Swears they never stopped playing in the dark.",
      Nyala:
        "Took photos all night. The camera roll stops right before the blackout.",
      Kaden: "Busser. Cleared Sugar’s table five minutes before the blackout.",
      Nicky: "Cooks in the back kitchen. Sugar owed three weeks of pay.",
      Phil: "Sugar’s oldest friend. Always thought the club would go to Phil one day.",
    }),
    weapons: [
      "candlestick lamp",
      "microphone cord",
      "champagne bottle",
      "letter opener",
      "pool cue",
      "brass ashtray",
    ],
    motives: [
      "Sugar had sold the club out from under them.",
      "Sugar found out they had been stealing from the register for years.",
      "Sugar was about to reveal who really wrote the club’s biggest hit.",
      "Sugar had changed his will that very morning.",
    ],
  },
];

const FAMILY_CASES: CaseFile[] = [
  {
    id: "lodge",
    title: "Snowed In at Pine Ridge Lodge",
    tagline: "No roads out. No phone signal. One less guest by morning.",
    intro:
      "The family rented a cabin lodge for the holidays. Then the blizzard hit: roads closed, power flickering, fire roaring. At midnight the lodge owner, Mr. Halvorsen, was found frozen stiff on the back deck — and the snow outside shows no footprints leaving. Whoever did it is still inside, warming their hands by the fire.",
    victim: "Mr. Halvorsen",
    victimNote:
      "Grumpy lodge owner. Charged for everything, even the firewood. Kept a lockbox nobody was allowed to touch.",
    timeOfDeath: "around midnight, when the lights went out",
    found:
      "Mr. Halvorsen was found on the deck, a mug of cocoa frozen solid in his hand.",
    places: [
      {
        name: "Fireplace Lounge",
        look: "A crackling fire, antlers on the wall, a half-finished puzzle on the rug.",
        herrings: [
          "A puzzle piece hidden under the couch cushion — someone was cheating.",
          "A marshmallow, burnt to charcoal, still on the stick.",
        ],
      },
      {
        name: "Hot Tub",
        look: "Steam rising into the snow. The bubbles are still on.",
        herrings: [
          "A rubber duck wearing tiny sunglasses.",
          "A towel frozen into the shape of a chair.",
        ],
      },
      {
        name: "Ski Room",
        look: "Skis, poles and a wall of wet boots dripping on the mat.",
        herrings: [
          "A ski pass from a resort three states away.",
          "A single mitten with a hole in the thumb.",
        ],
      },
      {
        name: "Kitchen",
        look: "A pot of chili, a stack of bowls, and a fridge humming loud.",
        herrings: [
          "A bag of cocoa powder with a hole chewed in it.",
          "A burnt grilled cheese hidden in the trash.",
        ],
      },
      {
        name: "Loft Bunks",
        look: "Bunk beds, sleeping bags, a flashlight left on.",
        herrings: [
          "A diary that just says “It’s too cold” forty times.",
          "A phone charger plugged into nothing.",
        ],
      },
      {
        name: "Back Deck",
        look: "Snow piled high, wind howling, a frozen grill under a tarp.",
        herrings: [
          "A snowman with a carrot nose and a suspicious smile.",
          "Icicles snapped off the railing — the wind did that.",
        ],
      },
    ],
    personas: fam({
      Dorian: "Booked the lodge. Argued with Halvorsen about the deposit.",
      Niah: "Claims she was in the hot tub the whole time. Her hair says otherwise.",
      Donyah:
        "Saw Halvorsen open the lockbox earlier. Hasn’t said a word about it.",
      Terry: "Volunteered to get more firewood — and was gone a long time.",
      Shaheen:
        "Found the lodge’s Wi-Fi password taped inside the owner’s office.",
      Eli: "First one awake, last one asleep. Notices everything.",
      "Grandma Yvonne": "Knew Halvorsen from back in the day. Won’t say how.",
      Sheikh:
        "Planned the trip schedule down to the minute. Midnight wasn’t on it.",
      Cicero:
        "Fixed the fuse box when the power first went out. Knows where every switch is.",
      Nyala: "Was building a snow fort by the deck before the storm got bad.",
      Kaden: "Lost a card game to Halvorsen. Paid for it in firewood duty.",
      Nicky: "Cooked the chili. Halvorsen said it needed salt. Big mistake.",
      Phil: "Took the last hot shower. Nobody has forgiven him.",
    }),
    weapons: [
      "icicle",
      "fire poker",
      "snow shovel",
      "frozen fish",
      "ski pole",
      "cast-iron kettle",
    ],
    motives: [
      "Halvorsen’s lockbox held the deed to land that belonged to their family.",
      "Halvorsen threatened to keep everyone’s deposit and call the police over a broken window.",
      "Halvorsen knew they had been sneaking out of the lodge every night.",
      "Halvorsen was planning to sell the lodge — the place where they proposed.",
    ],
  },
  {
    id: "wedding",
    title: "Something Borrowed, Someone Dead",
    tagline: "Dearly beloved, we are gathered here to find a killer.",
    intro:
      "The wedding was perfect — until the cake. Right after the first dance, the wedding planner, Clarence Vane, was found behind the dessert table, face-down in the second tier. The DJ is still playing. The guests are still dancing. And somewhere in the electric slide line, a killer is keeping perfect time.",
    victim: "Clarence Vane",
    victimNote:
      "Bossy wedding planner. Had a clipboard, a headset and a secret list of every guest’s embarrassing stories.",
    timeOfDeath: "around 9:15 pm, during the cake cutting",
    found:
      "Clarence Vane was found face-down in the second tier of the cake, headset still on.",
    places: [
      {
        name: "Dance Floor",
        look: "Disco lights, a crowd mid-slide, and a DJ who won’t stop.",
        herrings: [
          "A heel snapped clean off a shoe.",
          "A glow stick, still glowing, stuck to the ceiling.",
        ],
      },
      {
        name: "Dessert Table",
        look: "A ruined cake, a chocolate fountain, and nobody standing near it now.",
        herrings: [
          "A fork with frosting from the top tier — someone sneaked a taste.",
          "A cupcake with one candle, never lit.",
        ],
      },
      {
        name: "Photo Booth",
        look: "Props everywhere: giant glasses, feather boas, a cardboard crown.",
        herrings: [
          "A photo strip of four people making the same face.",
          "A rubber chicken prop. Why is there a rubber chicken?",
        ],
      },
      {
        name: "Bridal Suite",
        look: "Garment bags, a mirror covered in sticky notes, flowers everywhere.",
        herrings: [
          "A spare veil with a coffee stain.",
          "A note: “DO NOT let Uncle sing.”",
        ],
      },
      {
        name: "Parking Lot",
        look: "Tin cans tied to a car, “Just Married” written in shaving cream.",
        herrings: [
          "A shaving cream can, completely empty.",
          "A car alarm that has been going off since 8 pm.",
        ],
      },
      {
        name: "Kitchen",
        look: "Caterers rushing, plates stacked high, a sink full of champagne glasses.",
        herrings: [
          "A tray of shrimp that has definitely been out too long.",
          "A chef’s hat with a name stitched inside — the chef is on break.",
        ],
      },
    ],
    personas: fam({
      Dorian: "Best man. Had the rings. Lost the rings. Found the rings.",
      Niah: "Maid of honour. Clarence took her microphone during the toast.",
      Donyah:
        "In charge of the guest book. Says half the names in it are fake.",
      Terry: "Brought his own playlist. Clarence said no. Twice.",
      Shaheen: "Caught the bouquet. Looked terrified about it.",
      Eli: "Ring bearer energy. Everywhere at once, all night.",
      "Grandma Yvonne":
        "Sat front row. Saw everything. Approved of almost nothing.",
      Sheikh: "Gave the toast. Clarence cut it off at minute nine.",
      Cicero: "Ushered the guests. Seated Clarence right next to the speakers.",
      Nyala: "Flower girl duties. Has petals in places petals shouldn’t be.",
      Kaden: "Ran the photos. Has a picture of everyone — except at 9:15.",
      Nicky: "Did everyone’s hair. Clarence said the bride’s was “fine”.",
      Phil: "Showed up in a white suit. To a wedding. Clarence had words.",
    }),
    weapons: [
      "cake knife",
      "champagne bottle",
      "flower vase",
      "microphone stand",
      "garter belt",
      "heavy centerpiece",
    ],
    motives: [
      "Clarence was about to read their most embarrassing story out loud at the reception.",
      "Clarence had overcharged the family thousands of dollars and they found the receipts.",
      "Clarence tried to stop the wedding — and nearly succeeded.",
      "Clarence knew who really lost the rings, and was going to tell.",
    ],
  },
  {
    id: "videoshoot",
    title: "Cut! Murder on the Music Video Set",
    tagline: "Lights. Camera. Homicide.",
    intro:
      "The family landed cameo roles in a music video for a rising star. Smoke machines, a vintage car, an entire crew. Between takes, the director, Jax Monroe, was found slumped in his folding chair, megaphone at his feet. The cameras were rolling — but somebody switched them off for exactly two minutes.",
    victim: "Jax Monroe",
    victimNote:
      "Hotshot director. Yelled “again!” forty times a day. Owned the only copy of the footage everyone wanted.",
    timeOfDeath: "around 3:00 pm, during the lunch break",
    found:
      "Jax Monroe was found slumped in his director’s chair, megaphone at his feet.",
    places: [
      {
        name: "Main Stage",
        look: "A vintage car under bright lights, smoke drifting across the floor.",
        herrings: [
          "A tub of glitter, spilled in a perfect circle.",
          "A cardboard cutout of the singer, knocked over.",
        ],
      },
      {
        name: "Makeup Trailer",
        look: "Mirrors ringed with bulbs, wigs on stands, a curling iron still hot.",
        herrings: [
          "A wig with a twig stuck in it.",
          "A lipstick worn down to nothing.",
        ],
      },
      {
        name: "Wardrobe Rack",
        look: "Racks of sequins, leather jackets and one very large hat.",
        herrings: [
          "A jacket with a phone number written inside the collar.",
          "A sock. Just one. Glittery.",
        ],
      },
      {
        name: "Catering Tent",
        look: "Trays of wraps, a coffee urn, and a sign saying CAST FIRST.",
        herrings: [
          "A coffee cup with someone’s name spelled four different ways.",
          "A plate of wings with only the flats eaten.",
        ],
      },
      {
        name: "Control Booth",
        look: "Monitors, cables, a soundboard blinking red.",
        herrings: [
          "A sticky note with a password crossed out.",
          "An energy drink can, still cold, nobody claims.",
        ],
      },
      {
        name: "Back Lot",
        look: "Generators humming, a golf cart, and a fence with a gap in it.",
        herrings: [
          "Golf cart tyre tracks in a big lazy loop.",
          "A security badge for a totally different movie.",
        ],
      },
    ],
    personas: fam({
      Dorian: "Background dancer. Jax cut his best move from the final edit.",
      Niah: "Stylist for the day. Jax called her outfit choices “a crime”.",
      Donyah: "Ran the clapboard. Knows exactly who was where on every take.",
      Terry: "Drove the vintage car. Scratched it. Jax noticed.",
      Shaheen: "Wanted a speaking line. Didn’t get one.",
      Eli: "Kept wandering into the shot. Jax had him banned from set.",
      "Grandma Yvonne":
        "Brought her own folding chair. Sat in Jax’s by “accident”.",
      Sheikh:
        "Executive producer, technically. Paid for the shoot and wanted the final cut.",
      Cicero: "Ran the smoke machine. The smoke was thickest right at 3:00.",
      Nyala: "Choreographed the dance. Jax changed it twelve times.",
      Kaden:
        "Filmed behind-the-scenes on his phone. The battery died at the worst moment.",
      Nicky: "Did makeup. Jax made her redo his eyebrows four times.",
      Phil: "Did the lunch run. Came back with the wrong order and a strange story.",
    }),
    weapons: [
      "boom microphone",
      "sandbag",
      "curling iron",
      "clapboard",
      "light stand",
      "trophy prop",
    ],
    motives: [
      "Jax’s footage showed them doing something they swore never happened.",
      "Jax was cutting them out of the video entirely.",
      "Jax owed them money from a gig years ago and laughed about it.",
      "Jax was going to post their blooper reel online.",
    ],
  },
  {
    id: "cruise",
    title: "Overboard on the Family Cruise",
    tagline: "All-you-can-eat buffet. All-you-can-suspect family.",
    intro:
      "Seven days in the Caribbean, all inclusive. Night four: island night on the top deck, steel drums and limbo. At the stroke of eleven, the ship’s entertainment director, Captain Fun (real name: Gerald), was found tangled in the limbo pole. The ship is in the middle of the ocean. Nobody can leave — and the killer knows it.",
    victim: "Gerald “Captain Fun”",
    victimNote:
      "Entertainment director. Ran every game with a whistle. Had been quietly cheating the trivia night so his favourites won.",
    timeOfDeath: "around 11:00 pm, during limbo night",
    found:
      "Captain Fun was found tangled in the limbo pole, whistle still around his neck.",
    places: [
      {
        name: "Pool Deck",
        look: "Lounge chairs, steel drums, and a limbo pole lying in the water.",
        herrings: [
          "A coconut cup with a tiny umbrella, still full.",
          "A flip-flop floating in circles in the pool.",
        ],
      },
      {
        name: "Buffet",
        look: "A dessert station, an ice sculpture of a dolphin, and a lot of crab legs.",
        herrings: [
          "A plate piled with eleven crab legs, abandoned.",
          "The ice dolphin is missing its nose — it melted, the chef says.",
        ],
      },
      {
        name: "Casino",
        look: "Slot machines ringing, a blackjack table, and a chip on the carpet.",
        herrings: [
          "A poker chip worth more than the whole trip.",
          "A lucky rabbit’s foot keychain, not so lucky now.",
        ],
      },
      {
        name: "Cabin Hallway",
        look: "Long, narrow, identical doors, room service trays stacked outside.",
        herrings: [
          "A “Do Not Disturb” sign hung upside down.",
          "A room service order for nine desserts and no meal.",
        ],
      },
      {
        name: "Karaoke Lounge",
        look: "Neon lights, a tiny stage, and a microphone still warm.",
        herrings: [
          "A song request slip: “Anything but this song again”.",
          "A tambourine with a dent in it from enthusiasm.",
        ],
      },
      {
        name: "Lifeboat Station",
        look: "Orange vests, a dark corner, and the sound of waves below.",
        herrings: [
          "A life vest with a name tag from a different ship.",
          "Binoculars pointed at a passing island.",
        ],
      },
    ],
    personas: fam({
      Dorian:
        "Won the limbo contest two nights running. Lost tonight. Took it hard.",
      Niah: "Spa day every day. Says she never left the spa. The spa closes at nine.",
      Donyah:
        "Booked the trip for everyone. Found an extra charge on the bill.",
      Terry:
        "Challenged Captain Fun to trivia. Lost to a question that was wrong.",
      Shaheen: "Has been to the casino every night. Up big, he says.",
      Eli: "Made friends with the whole crew in two days. Knows the ship’s secrets.",
      "Grandma Yvonne":
        "Brought her own seasoning to the buffet. The chef took it personally.",
      Sheikh:
        "Planned every shore excursion. Captain Fun cancelled his favourite.",
      Cicero: "Signed up for the talent show. Captain Fun gave his slot away.",
      Nyala: "Her cabin is right by the lifeboat station. She heard something.",
      Kaden: "Won the belly-flop contest. The prize never showed up.",
      Nicky: "Captain Fun dragged her into the dance-off without asking.",
      Phil: "Fell asleep by the pool on day one. The sunburn makes him easy to spot.",
    }),
    weapons: [
      "limbo pole",
      "life preserver",
      "conga drum",
      "anchor paperweight",
      "frozen lobster",
      "champagne flute",
    ],
    motives: [
      "Captain Fun rigged trivia night and cost them the grand prize.",
      "Captain Fun saw them doing something at the casino they would rather keep quiet.",
      "Captain Fun was about to have them kicked off the ship at the next port.",
      "Captain Fun found out they had sneaked a stowaway on board.",
    ],
  },
  {
    id: "gameshow",
    title: "Final Round: Murder on Family Feast",
    tagline: "Survey says… somebody did it.",
    intro:
      "The family made it onto Family Feast, the hottest game show on TV. Bright lights, a live audience, a $50,000 grand prize. During the commercial break before the final round, host Chip Diamond — perfect teeth, terrible jokes — was found slumped behind the prize wheel. The cameras come back on in five minutes. Find the killer before the show goes live.",
    victim: "Chip Diamond",
    victimNote:
      "Game show host for twenty years. Charming on camera, cruel off it. Kept the answer cards in his jacket pocket — and they are missing.",
    timeOfDeath: "around 7:45 pm, during the commercial break",
    found:
      "Chip Diamond was found slumped behind the prize wheel, still holding his cue cards.",
    places: [
      {
        name: "Main Stage",
        look: "Podiums, a giant scoreboard, and the prize wheel still spinning slowly.",
        herrings: [
          "A buzzer that sticks every time you press it.",
          "Confetti from the last show, swept into a corner.",
        ],
      },
      {
        name: "Green Room",
        look: "A couch, a mirror, and a snack table that has been completely raided.",
        herrings: [
          "An empty bag of hot chips and orange fingerprints on the remote.",
          "A contestant badge for a family from last season.",
        ],
      },
      {
        name: "Control Room",
        look: "Rows of screens, a countdown clock, and a producer’s cold coffee.",
        herrings: [
          "A script with every joke crossed out in red pen.",
          "A sticky note: “Do NOT let Chip ad-lib.”",
        ],
      },
      {
        name: "Prize Vault",
        look: "A cage of prizes: a jet ski, a fridge, and a giant novelty cheque.",
        herrings: [
          "A jet ski key on a floating keychain.",
          "A blender still in its box with a dent in the corner.",
        ],
      },
      {
        name: "Makeup Room",
        look: "Powder, hairspray, and a chair with CHIP stitched on the back.",
        herrings: [
          "A tub of teeth-whitening strips, nearly empty.",
          "A toupee on a stand. Whose? Nobody will say.",
        ],
      },
      {
        name: "Audience Seats",
        look: "Three hundred empty chairs and an APPLAUSE sign flickering.",
        herrings: [
          "A homemade sign: “WE LOVE YOU CHIP” with the CHIP scribbled out.",
          "A lost phone playing the show’s theme song on repeat.",
        ],
      },
    ],
    personas: fam({
      Dorian: "Team captain. Chip mocked his answer on live TV.",
      Niah: "Buzzed in early three times. Chip docked the points every time.",
      Donyah:
        "Walked past the answer cards in the green room. Says she didn’t look.",
      Terry: "Spun the prize wheel so hard it came off its hinge.",
      Shaheen: "Kept the family’s score. Thinks the scoreboard was rigged.",
      Eli: "Took the backstage tour twice. Knows every hallway.",
      "Grandma Yvonne":
        "Shouted every answer before the contestants could. Chip did not like it.",
      Sheikh:
        "Read the prize contract. Found a clause that cancels the prize if the host “is unavailable”.",
      Cicero: "Sat in the audience to cheer. Left his seat during the break.",
      Nyala: "Was promised a walk-on. Chip forgot her name on air.",
      Kaden: "Filmed everything for the family group chat — except the break.",
      Nicky: "Designed the team’s matching outfits. Chip called them “loud”.",
      Phil: "Ate all the green room snacks. Chip banned him from the green room.",
    }),
    weapons: [
      "golden buzzer",
      "host trophy",
      "prize wheel peg",
      "stage spotlight",
      "novelty cheque",
      "microphone",
    ],
    motives: [
      "Chip was rigging the final round so another family would win.",
      "Chip was about to disqualify them for seeing the answers.",
      "Chip had their worst blooper and planned to play it on air.",
      "Chip owed them money from a bet he swore he never made.",
    ],
  },
  {
    id: "dits",
    title: "Last Call at Dit’s Restaurant & Grill",
    tagline: "Oxtail on the stove. A body in the walk-in.",
    intro:
      "Saturday night at Dit’s Restaurant & Grill: a full house, jerk smoke rolling off the grill, and the family’s long table booked for a birthday dinner. Just before the cake came out, the restaurant’s new investor, Mr. Bartholomew Crane, was found locked in the walk-in freezer. The front door was bolted for the private party. Whoever did it is still sitting at the table.",
    victim: "Mr. Crane",
    victimNote:
      "Bought half of Dit’s last month. Wanted to change the recipes, shrink the portions and raise the prices.",
    timeOfDeath: "around 9:15 pm, just before the birthday cake",
    found:
      "Mr. Crane was found in the walk-in freezer, a clipboard of new menu prices frozen to his glove.",
    places: [
      {
        name: "Dining Room",
        look: "Long tables pushed together, balloons, and a birthday banner hanging a little crooked.",
        herrings: [
          "A birthday card signed by everyone except one person.",
          "A napkin folded into a swan, then crushed flat.",
        ],
      },
      {
        name: "Grill Line",
        look: "Jerk chicken smoking, flames jumping, a ticket rail full of orders.",
        herrings: [
          "A burnt festival with one bite out of it.",
          "A bottle of scotch bonnet sauce with the cap missing.",
        ],
      },
      {
        name: "Walk-in Freezer",
        look: "Frosted shelves, boxes of meat, and a latch that sticks if you slam it.",
        herrings: [
          "A tub of rum raisin ice cream with a spoon still in it.",
          "A frozen work glove that belongs to the kitchen staff.",
        ],
      },
      {
        name: "Bar",
        look: "Sorrel on tap and a TV replaying the cricket highlights.",
        herrings: [
          "A bar tab left open under a fake name.",
          "A lime wedge squeezed completely dry.",
        ],
      },
      {
        name: "Back Office",
        look: "A desk buried in receipts and a photo from the restaurant’s opening day.",
        herrings: [
          "A letter from the health inspector — the restaurant passed.",
          "The first dollar the restaurant ever made, framed on the wall.",
        ],
      },
      {
        name: "Patio",
        look: "String lights, dominoes slapping the table, and old reggae on the speaker.",
        herrings: [
          "A domino game stopped on a double six.",
          "Sunglasses left on a chair — at night.",
        ],
      },
    ],
    personas: fam({
      Dorian: "Booked the private party. Got into it with Crane over the bill.",
      Niah: "Guest of honor. Crane cut the cake order in half.",
      Donyah: "Waited tables here for years. Crane wanted to cut the staff.",
      Terry: "Runs the grill. Crane wanted to change the jerk recipe.",
      Shaheen:
        "Keeps the books at Dit’s. Found numbers in Crane’s papers that don’t add up.",
      Eli: "Won every domino game on the patio. Had a clear view of the back door.",
      "Grandma Yvonne":
        "Gave Dit’s the original oxtail recipe. Crane wanted it off the menu.",
      Sheikh: "Gave a toast before dinner. Disappeared right after.",
      Cicero:
        "Brought a cooler of their own drinks. Crane made them leave it outside.",
      Nyala: "Decorated the dining room. Swears someone moved the balloons.",
      Kaden:
        "Was sent to the walk-in for ice. Says the latch was already stuck.",
      Nicky:
        "Baked the birthday cake at home. Crane said it tasted store-bought.",
      Phil: "Fixed the freezer door last week. Knows exactly how the latch sticks.",
    }),
    weapons: [
      "cast-iron Dutch pot",
      "meat cleaver",
      "rolling pin",
      "bottle of rum",
      "frozen leg of lamb",
      "box of dominoes",
    ],
    motives: [
      "Crane was going to fire the whole staff and close Dit’s for a remodel.",
      "Crane found out they had been taking food home without paying.",
      "Crane was going to sell the family oxtail recipe to a restaurant chain.",
      "Crane had proof they still owed him money from an old bet.",
    ],
  },
  {
    id: "bank",
    title: "Heist Night at the Bank of Jamaica",
    tagline: "The vault was locked. The manager wasn’t so lucky.",
    intro:
      "The family was invited to an after-hours gala in the grand hall of the Bank of Jamaica in Kingston. Halfway through the speeches the alarms blared and the lights went red. When the guards got the doors open again, vault manager Mr. Augustus Pryce was dead beside the vault — and one gold bar was gone. The building went into lockdown. Nobody has left.",
    victim: "Mr. Pryce",
    victimNote:
      "Ran the vault for twenty years. Knew every combination. Kept a black notebook of everybody’s debts.",
    timeOfDeath: "around 10:00 pm, when the alarms went off",
    found:
      "Mr. Pryce lay beside the open vault door, one gold coin clutched in his fist.",
    places: [
      {
        name: "Grand Hall",
        look: "Marble floors, a chandelier, and rows of chairs facing an empty podium.",
        herrings: [
          "A speech with the last page missing.",
          "A champagne glass with a tiny Jamaican flag pin dropped inside.",
        ],
      },
      {
        name: "Vault",
        look: "A steel door a foot thick and safety deposit boxes floor to ceiling.",
        herrings: [
          "A deposit box full of old coins from 1969.",
          "A gold bar wrapper — it’s chocolate.",
        ],
      },
      {
        name: "Money Museum",
        look: "Glass cases of old banknotes and coins, and a display about Jamaica’s first dollar.",
        herrings: [
          "A fingerprint smudge on a display case — from a school trip this morning.",
          "A museum brochure folded into a paper airplane.",
        ],
      },
      {
        name: "Security Room",
        look: "A wall of screens, half of them showing nothing but static.",
        herrings: [
          "A guard’s crossword, finished in pen.",
          "A cold cup of Blue Mountain coffee.",
        ],
      },
      {
        name: "Teller Windows",
        look: "A long counter, pens on chains, and a “Next customer, please” sign.",
        herrings: [
          "A deposit slip with a phone number on the back.",
          "A pen that isn’t chained to anything.",
        ],
      },
      {
        name: "Rooftop Terrace",
        look: "Kingston lights, a cool breeze, and the harbour far below.",
        herrings: [
          "Cigar ash on the railing, hours old.",
          "A dropped earring shaped like a hummingbird.",
        ],
      },
    ],
    personas: fam({
      Dorian: "Got an invitation to the gala. Nobody knows how.",
      Niah: "Opened a safety deposit box this afternoon. Won’t say what’s inside.",
      Donyah:
        "Took the vault tour and asked a lot of questions about the locks.",
      Terry: "Retired bank guard. Still knows the shift change by heart.",
      Shaheen:
        "Accountant. Spotted something wrong in Pryce’s ledger last month.",
      Eli: "Was on the rooftop when the alarms went off. Alone.",
      "Grandma Yvonne":
        "Has banked here for fifty years. Pryce once lost her savings book.",
      Sheikh: "Gave a speech at the gala. Pryce heckled from the front row.",
      Cicero:
        "Fixed the security cameras last week. Half of them are static tonight.",
      Nyala:
        "Spent the whole night in the money museum. Knows every coin by heart.",
      Kaden: "Asked Pryce for a summer job. Got laughed at.",
      Nicky: "Catered the gala. Pryce complained about the patties.",
      Phil: "Owes Pryce money. It’s in the black notebook — and the notebook is missing.",
    }),
    weapons: [
      "gold bar",
      "bag of coins",
      "velvet rope",
      "letter opener",
      "marble paperweight",
      "heavy ledger",
    ],
    motives: [
      "Pryce’s black notebook showed exactly how much they owed.",
      "Pryce caught them trying to open a deposit box that wasn’t theirs.",
      "Pryce was about to report a mistake that would cost them their job.",
      "Pryce knew the real story of where the family money came from.",
    ],
  },
];

export const CASES: CaseFile[] = [...FAMILY_CASES, ...STORY_CASES];

/** Physical traits every suspect has, in public. The killer’s traits leave evidence. */
export const TRAIT_CATS = [
  {
    id: "shoes",
    label: "Shoes",
    values: ["boots", "sneakers", "dress shoes", "sandals"],
  },
  {
    id: "extra",
    label: "Wearing",
    values: ["glasses", "a hat", "a watch", "a gold chain"],
  },
  { id: "hand", label: "Hand", values: ["left-handed", "right-handed"] },
] as const;
export type TraitCat = (typeof TRAIT_CATS)[number]["id"];

export const TRAIT_ICON: Record<string, string> = {
  boots: "🥾",
  sneakers: "👟",
  "dress shoes": "👞",
  sandals: "🩴",
  glasses: "👓",
  "a hat": "🎩",
  "a watch": "⌚",
  "a gold chain": "📿",
  "left-handed": "🤚L",
  "right-handed": "R✋",
};

/** Two wordings for each trait clue, so repeated clues read differently. */
export const TRAIT_CLUES: Record<string, [string, string]> = {
  boots: [
    "Heavy boot prints at the {place}, heading for the door.",
    "A clump of mud from a boot tread, still wet, by the {place}.",
  ],
  sneakers: [
    "A sneaker scuff on the {place} floor — someone left in a hurry.",
    "A sneaker lace, snapped, caught on a nail at the {place}.",
  ],
  "dress shoes": [
    "A hard-soled dress-shoe print, sharp and clean, at the {place}.",
    "A shoe-shine smear on the {place} floorboards.",
  ],
  sandals: [
    "A sandal strap, torn off, left at the {place}.",
    "Bare toe prints next to a sandal sole at the {place}.",
  ],
  glasses: [
    "A cracked lens from a pair of glasses at the {place}.",
    "A tiny glasses screw on the {place} floor.",
  ],
  "a hat": [
    "A hat lying upside down at the {place}, brim bent.",
    "Hat-band fibres snagged on a hook at the {place}.",
  ],
  "a watch": [
    "A broken watch strap — not the victim’s — at the {place}.",
    "A watch face, stopped at the time of death, at the {place}.",
  ],
  "a gold chain": [
    "A gold chain link caught on the victim’s sleeve — found at the {place}.",
    "A gold clasp, freshly snapped, at the {place}.",
  ],
  "left-handed": [
    "A note at the {place} written by a left hand — the ink smeared to the right.",
    "The bruise pattern found at the {place} shows a left-handed blow.",
  ],
  "right-handed": [
    "A note at the {place} written by a right hand, slanting hard.",
    "The bruise pattern found at the {place} shows a right-handed blow.",
  ],
};

/** Personas for seats: a player whose name matches a suspect plays that suspect; the rest are dealt from what is left. */
export function matchPersonas(
  file: CaseFile,
  names: string[],
  deal: number[],
): number[] {
  const norm = (x: string) =>
    x
      .toLowerCase()
      .replace(/[^a-z]+/g, " ")
      .trim();
  const taken = new Set<number>();
  const out: (number | null)[] = names.map((n) => {
    const nm = norm(n);
    if (!nm) return null;
    const i = file.personas.findIndex(
      (p, k) =>
        !taken.has(k) &&
        (norm(p.name) === nm || norm(p.name).split(" ").includes(nm)),
    );
    if (i < 0) return null;
    taken.add(i);
    return i;
  });
  const rest = deal.filter((k) => !taken.has(k));
  return out.map((v) => v ?? rest.shift()!);
}

export function caseById(id: string): CaseFile {
  return CASES.find((c) => c.id === id) ?? CASES[0]!;
}

export const CASE_OPTIONS = [
  { id: "random", label: "Surprise me", hint: "A random case file." },
  ...CASES.map((c) => ({ id: c.id, label: c.title, hint: c.tagline })),
];
