/**
 * More Hidden Link puzzles, written compactly: one puzzle per line,
 * `value ~ link: item; item; item ~ (four groups) ~ authoring note`.
 * Groups go from easiest to hardest. Categories marked (Compendium) come from
 * the owner's Connections compendium, checked and cut to the three best items.
 */
import type { LinkPuzzle } from './puzzles';

const RAW = `
200 ~ Christmas dinner meats: Goose; Ham; Turkey ~ Reindeer: Comet; Cupid; Dasher ~ Snowman parts: Carrot; Coal; Scarf ~ Gift-wrapping supplies: Bow; Ribbon; Tape ~ Compendium. Comet looks like space; Bow looks like archery.
400 ~ Hanukkah symbols: Dreidel; Gelt; Menorah ~ Hot holiday drinks: Eggnog; Hot Cocoa; Apple Cider ~ Nutcracker characters: Clara; Drosselmeyer; Mouse King ~ ___ Bell: Jingle; Liberty; Taco ~ Compendium. Taco Bell.
400 ~ Things you hang at Christmas: Garland; Mistletoe; Stocking ~ Holiday movie heroes: Buddy; Clark; Kevin ~ Home Alone traps: Blowtorch; Iron; Paint Can ~ Another word for "present": Current; Gift; Here ~ Compendium. Kevin is the Home Alone hero, not a trap.
200 ~ Winter sports: Curling; Luge; Hockey ~ Things that melt: Butter; Icicle; Snowman ~ Things with bells: Bicycle; Cow; Sleigh ~ Christmas ___: Carol; Eve; Morning ~ Compendium.
400 ~ Holiday baking spices: Cinnamon; Clove; Nutmeg ~ In a nativity scene: Manger; Shepherd; Wise Man ~ Things that sparkle: Glitter; Sequin; Tinsel ~ Words before "Night": Holy; Silent; Starry ~ Compendium. Tinsel and Silent are anagrams.
600 ~ Santa ___: Barbara; Claus; Monica ~ Winter ___: Break; Coat; Wonderland ~ Merry ___: Go-Round; Widow; Christmas ~ Anagrams of LISTEN: Enlist; Inlets; Tinsel ~ Compendium. Merry Christmas looks like the holiday group.
400 ~ ___ Lights: Fairy; Flood; Northern ~ ___ Star: Death; Lone; North ~ Snow ___: Ball; Cone; Plow ~ Egg ___: Beater; Roll; Nog ~ Compendium. Northern and North.
400 ~ Winter weather: Sleet; Hail; Flurry ~ Candy ___: Apple; Corn; Crush ~ Words before "Tree": Cherry; Family; Palm ~ Cold ___: Shoulder; Snap; War ~ Compendium. Candy Crush.
600 ~ Palindromes: Civic; Kayak; Radar ~ Anagrams of REACT: Crate; Cater; Trace ~ Anagrams of STEAL: Least; Slate; Stale ~ Anagrams of REINS: Resin; Rinse; Siren ~ Compendium.
600 ~ Palindromic names: Anna; Hannah; Otto ~ Anagrams of POST: Stop; Spot; Tops ~ Anagrams of VEIL: Evil; Live; Vile ~ Animals spelled backward: Flow; God; Tab ~ Compendium. Wolf, dog, bat backward.
400 ~ Bank account types: Checking; Savings; Money Market ~ Ways to send money: Wire; Money Order; Zelle ~ On a paper check: Memo; Payee; Routing Number ~ Mortgage terms: Escrow; Collateral; Principal ~ Compendium. Principal sounds like school.
200 ~ '90s collectible crazes: Beanie Babies; Pogs; Troll Dolls ~ '90s action toys: Bop It; Koosh Ball; Super Soaker ~ '90s make-it toys: Easy-Bake Oven; Magna Doodle; Creepy Crawlers ~ '90s talking toys: Tickle Me Elmo; Talkboy; Furby ~ Compendium.
200 ~ Toy cars: Hot Wheels; Micro Machines; Tonka ~ '90s board games: Crossfire; Dream Phone; Guesstures ~ Handheld game systems: Game Gear; Lynx; Game Boy ~ '90s home consoles: Dreamcast; Nintendo 64; Sega Saturn ~ Compendium.
400 ~ '90s music players: Boombox; MiniDisc; Discman ~ Early internet gear: Dial-Up Modem; Floppy Disk; Zip Drive ~ '90s phones and pagers: Beeper; Answering Machine; Payphone ~ '90s office tech: Fax Machine; Overhead Projector; Dot Matrix Printer ~ Compendium.
400 ~ TLC hits: Creep; No Scrubs; Waterfalls ~ Boyz II Men hits: End of the Road; Motownphilly; On Bended Knee ~ Mariah Carey hits: Fantasy; Honey; Always Be My Baby ~ Aaliyah hits: Are You That Somebody; Back & Forth; One in a Million ~ Compendium.
600 ~ Usher hits: My Way; Nice & Slow; You Make Me Wanna ~ Toni Braxton hits: Un-Break My Heart; Breathe Again; Another Sad Love Song ~ Mary J. Blige hits: Real Love; Be Happy; Not Gon' Cry ~ Janet Jackson hits: Again; If; That's the Way Love Goes ~ Compendium. Real Love and Be Happy sound like any love song.
400 ~ '90s party anthems: No Diggity; Poison; This Is How We Do It ~ Words before "Jam": Pearl; Space; Traffic ~ Super ___: Bowl; Glue; Soaker ~ Singers who are everyday words: Usher; Faith; Brandy ~ Compendium. Space Jam is a movie.
200 ~ One-word '90s movies: Clueless; Friday; Titanic ~ One-word sitcoms: Blossom; Friends; Seinfeld ~ '90s fashion: Bucket Hat; Cargo Pants; Choker ~ Brandy or Monica hits: The Boy Is Mine; Angel of Mine; Have You Ever ~ Compendium. Friday and Friends.
200 ~ Parts of a book: Chapter; Index; Spine ~ Book genres: Biography; Mystery; Fantasy ~ Types of poem: Haiku; Limerick; Sonnet ~ Shakespeare plays: Hamlet; Macbeth; Othello ~ Compendium.
400 ~ ___ Verse: Blank; Free; Uni ~ Words before "Tale": Fairy; Folk; Tall ~ ___ Fiction: Fan; Pulp; Science ~ Words before "Book": Comic; Face; Note ~ Compendium.
400 ~ Famous detectives: Holmes; Poirot; Marple ~ Figures of speech: Metaphor; Simile; Hyperbole ~ Newspaper sections: Classifieds; Obituary; Sports ~ Things with a spine: Book; Cactus; Hedgehog ~ Compendium.
600 ~ Reference books: Almanac; Dictionary; Thesaurus ~ Pen names: Mark Twain; George Eliot; Dr. Seuss ~ Persuasive appeals: Ethos; Logos; Pathos ~ Starting with a Greek letter: Alphabet; Betamax; Pistachio ~ Compendium. Logos look like brand logos.
200 ~ Parts of a sentence: Subject; Predicate; Clause ~ Ghost ___: Writer; Town; Story ~ Spelled like a letter: Bee; Jay; Queue ~ Sound like a number: Ate; Won; Too ~ Compendium. Clause sounds like Claus.
600 ~ Starts with an animal: Catalog; Dogma; Pigment ~ Starts with a body part: Armor; Earnest; Legend ~ Starts with a color: Redundant; Tangent; Blueprint ~ Starts with a fruit: Figment; Limelight; Plummet ~ Compendium. Pigment and Figment rhyme.
600 ~ Starts with a vehicle: Business; Carnival; Vanilla ~ Starts with a metal: Golden; Ironic; Tinsel ~ Starts with weather: Mistake; Window; Sunday ~ Starts with clothing: Hatred; Captain; Coattail ~ Compendium.
600 ~ Ends with an animal: Acrobat; Democrat; Scapegoat ~ Ends with a body part: Alarm; Unhand; Urchin ~ Ends with a number: Alone; Often; Canine ~ Ends with a drink: Export; Margin; Swine ~ Compendium. Port, gin, wine.
600 ~ Silent first letter: Gnome; Knight; Knuckle ~ "-ough" words: Cough; Dough; Through ~ Ends with an insect: Adamant; Frisbee; Humbug ~ Ends with an instrument: Eardrum; Foghorn; Absolute ~ Compendium.
400 ~ Often misspelled: Calendar; Separate; Necessary ~ Double-letter traps: Accommodate; Embarrass; Millennium ~ Silent last letter: Ballet; Coup; Plumb ~ Said nothing like it's spelled: Colonel; Worcestershire; Lieutenant ~ Compendium.
200 ~ Government agencies: CIA; FBI; IRS ~ Texting shorthand: BRB; FOMO; YOLO ~ File types: GIF; JPEG; PDF ~ Acronyms said as words: Laser; Scuba; Taser ~ Compendium.
200 ~ Sports leagues: MLB; NBA; NFL ~ TV channels: MTV; BET; HBO ~ Hospital letters: CPR; ICU; MRI ~ Office letters: ASAP; CEO; PTO ~ Compendium.
400 ~ Prime numbers: Two; Eleven; Seventeen ~ Roman numerals: C; D; M ~ Computer memory: Bit; Byte; Nibble ~ ___ Point: Boiling; Decimal; Focal ~ Compendium. Nibble sounds like food.
400 ~ Animal sounds: Moo; Hiss; Buzz ~ Crash sounds: Bang; Clang; Thud ~ Sold by the dozen: Eggs; Donuts; Roses ~ Sound like two letters: Easy; Envy; Essay ~ Compendium. EZ, NV, SA.
200 ~ Cookout sides: Potato Salad; Mac and Cheese; Baked Beans ~ Cookout drinks: Kool-Aid; Sweet Tea; Lemonade ~ At the grill: Tongs; Spatula; Charcoal ~ Cookout card games: Spades; Bid Whist; Tonk ~ Ask who made the potato salad.
400 ~ Line dances: Electric Slide; Wobble; Cupid Shuffle ~ '80s and '90s dances: Running Man; Roger Rabbit; Cabbage Patch ~ 2000s dance crazes: Soulja Boy; Stanky Leg; Dougie ~ Jamaican dances: Dutty Wine; Bogle; Butterfly ~ Cupid Shuffle sounds like the reindeer.
400 ~ Soul food: Collard Greens; Candied Yams; Cornbread ~ Jamaican dishes: Ackee and Saltfish; Jerk Chicken; Festival ~ Hot sauces: Texas Pete; Crystal; Tabasco ~ Seasonings: Lawry's; Old Bay; Adobo ~ Festival is the fried dumpling. Crystal is a hot sauce.
200 ~ Protective styles: Box Braids; Cornrows; Locs ~ Barbershop cuts: Fade; Caesar; Edge Up ~ On the vanity: Hot Comb; Pick; Bonnet ~ Classic hair products: Blue Magic; Pink Lotion; Murray's ~ Pick can be a guitar pick.
400 ~ Black sitcoms: Martin; Moesha; Living Single ~ Sitcom dads: Uncle Phil; Carl Winslow; Cliff Huxtable ~ Sitcom moms: Clair; Aunt Viv; Harriette ~ Sitcom kids: Rudy; Ashley; Eddie ~ Martin is a show here, not a person.
400 ~ HBCUs: Howard; Spelman; Morehouse ~ Ivy League: Harvard; Yale; Princeton ~ Big Ten schools: Michigan; Ohio State; Purdue ~ New Jersey colleges: Rutgers; Seton Hall; Montclair State ~ Howard and Harvard.
200 ~ In Grandma's purse: Peppermints; Tissues; Lotion ~ Junk drawer: Batteries; Rubber Bands; Takeout Menus ~ Sewing kit: Needle; Thimble; Thread ~ Under the sink: Bleach; Sponges; Plunger ~ The cookie tin always holds the sewing kit.
400 ~ Rappers from Queens: Nas; LL Cool J; 50 Cent ~ Rappers from Brooklyn: Jay-Z; Biggie; Lil' Kim ~ Stars from New Jersey: Queen Latifah; Redman; Lauryn Hill ~ Rappers from LA County: Dr. Dre; Kendrick Lamar; Ice Cube ~ Queen Latifah sounds like Queens.
400 ~ Nets greats: Kidd; Vince Carter; Dr. J ~ Knicks greats: Ewing; Frazier; Melo ~ Lakers greats: Kobe; Magic; Kareem ~ Celtics greats: Bird; Russell; Pierce ~ Magic is also Orlando's team.
200 ~ NFL teams: Bears; Eagles; Dolphins ~ MLB teams: Yankees; Mets; Dodgers ~ NBA teams: Heat; Thunder; Bucks ~ NHL teams: Devils; Islanders; Penguins ~ Penguins and Eagles are both birds.
200 ~ Fast food mascots: Ronald; The King; Jack ~ Cereals: Froot Loops; Honey Nut Cheerios; Lucky Charms ~ Pizza chains: Domino's; Papa John's; Little Caesars ~ Chicken spots: Popeyes; Church's; Bojangles ~ Domino's and the game. Jack is Jack in the Box.
400 ~ Penny candy: Now and Later; Laffy Taffy; Jolly Rancher ~ Ice cream truck: Choco Taco; Bomb Pop; Strawberry Shortcake ~ Little Debbie: Oatmeal Creme Pie; Swiss Roll; Honey Bun ~ Corner store drinks: Arizona; Snapple; Quarter Water ~ Strawberry Shortcake is also a cartoon.
400 ~ ___ Pie: Sweet Potato; Pot; Key Lime ~ ___ Cake: Pound; Cup; Pan ~ ___ Bread: Corn; Banana; Ginger ~ ___ Roll: Egg; Cinnamon; Spring ~ Banana cake exists, but bread is the classic.
400 ~ Things with keys: Piano; Keyboard; Map ~ Things with teeth: Comb; Saw; Zipper ~ Things with eyes: Needle; Potato; Hurricane ~ Things with tongues: Shoe; Bell; Wagon ~ A map has a key; a needle has an eye.
200 ~ Shades of red: Crimson; Scarlet; Maroon ~ Shades of blue: Navy; Teal; Cobalt ~ Shades of green: Olive; Jade; Emerald ~ Shades of yellow: Mustard; Gold; Lemon ~ Olive, mustard and lemon are foods too.
200 ~ Baby animals: Kid; Joey; Calf ~ Animal groups: Pride; Herd; Flock ~ Animal homes: Den; Hive; Burrow ~ Male animals: Buck; Rooster; Bull ~ Kid is a goat. Buck is also money.
400 ~ Spades talk: Books; Bags; Nil ~ Dominoes talk: Boneyard; Spinner; Six Love ~ Poker talk: Flush; Bluff; River ~ Bingo talk: Free Space; Dauber; Blackout ~ Books and Bags are Spades.
200 ~ Money slang: Bread; Bands; Paper ~ Coins: Penny; Nickel; Dime ~ Big banks: Chase; Wells Fargo; Citi ~ Credit bureaus: Equifax; Experian; TransUnion ~ Chase is also a verb.
400 ~ New Jersey cities: Hackensack; Paterson; Newark ~ Jersey Shore towns: Asbury Park; Wildwood; Atlantic City ~ New Jersey music legends: Bon Jovi; Whitney Houston; Bruce Springsteen ~ New York boroughs: Queens; Bronx; Brooklyn ~ Whitney is from Newark.
200 ~ School supplies: Protractor; Trapper Keeper; Lunchbox ~ School subjects: Algebra; Chemistry; Gym ~ School staff: Principal; Counselor; Janitor ~ School events: Field Day; Prom; Picture Day ~ Principal and principle.
400 ~ Nurse's gear: Stethoscope; Scrubs; Clipboard ~ Chef's gear: Apron; Whisk; Toque ~ Barber's gear: Clippers; Cape; Razor ~ Mechanic's gear: Wrench; Jack; Dipstick ~ Cape sounds like a superhero.
200 ~ How you like your eggs: Scrambled; Poached; Over Easy ~ Pancake toppings: Syrup; Blueberries; Whipped Cream ~ Grits toppings: Cheese; Shrimp; Sugar ~ Breakfast meats: Bacon; Sausage; Scrapple ~ Salt or sugar on grits.
400 ~ Greek gods: Zeus; Poseidon; Hades ~ NASA programs: Apollo; Gemini; Artemis ~ Planets: Venus; Neptune; Saturn ~ Brands from myth: Nike; Pandora; Trident ~ Apollo and Artemis are gods too.
200 ~ Storms: Hurricane; Tornado; Blizzard ~ Clouds: Cumulus; Cirrus; Stratus ~ Weather tools: Thermometer; Barometer; Rain Gauge ~ Forecast words: Humid; Overcast; Breezy
400 ~ Countertop cookers: Air Fryer; Crock-Pot; Instant Pot ~ Pans: Cast Iron; Wok; Dutch Oven ~ Utensils: Ladle; Spatula; Whisk ~ Leftover containers: Tupperware; Cool Whip Tub; Ziploc ~ The Cool Whip tub never holds Cool Whip.
200 ~ Social apps: Instagram; TikTok; Snapchat ~ Payment apps: Cash App; Venmo; PayPal ~ Ride apps: Uber; Lyft; Via ~ Streaming services: Netflix; Hulu; Peacock ~ Peacock is a bird.
600 ~ Fresh ___: Prince; Start; Air ~ Purple ___: Rain; Heart; Haze ~ Golden ___: Girls; Retriever; Gate ~ Silver ___: Spoon; Lining; Screen ~ Golden Gate and Silver Screen.
200 ~ Motown groups: Temptations; Supremes; Four Tops ~ Soul singers: Aretha; Otis; Marvin ~ Funk bands: Parliament; Earth Wind & Fire; Kool & the Gang ~ Divas: Whitney; Mariah; Celine ~ Marvin Gaye was Motown, but he was not a group.
400 ~ Black movie classics: Friday; Boyz n the Hood; Coming to America ~ Spike Lee films: Do the Right Thing; Malcolm X; She's Gotta Have It ~ Tyler Perry characters: Madea; Mr. Brown; Joe ~ Martin Lawrence movies: Bad Boys; Big Momma's House; Life ~ Malcolm X starred Denzel.
400 ~ The Proud Family: Penny; Suga Mama; Oscar ~ The Boondocks: Huey; Riley; Granddad ~ Fat Albert's gang: Mushmouth; Dumb Donald; Rudy ~ The Simpsons kids: Bart; Lisa; Maggie ~ Suga Mama and Granddad are both grandparents.
200 ~ Supermarkets: ShopRite; Stop & Shop; Kroger ~ Big-box stores: Target; Walmart; Costco ~ Drugstores: CVS; Walgreens; Rite Aid ~ Dollar stores: Dollar Tree; Family Dollar; Dollar General
400 ~ ___ Sauce: Hot; Soy; Mumbo ~ ___ Salad: Potato; Fruit; Tuna ~ ___ Wings: Buffalo; Lemon Pepper; Honey Garlic ~ ___ Fries: French; Curly; Waffle ~ Mumbo sauce is a D.C. thing.
200 ~ In a car: Glove Box; Sunroof; Cup Holder ~ Road signs: Yield; Merge; Detour ~ Parts of a tire: Tread; Rim; Valve ~ Car brands: Buick; Lexus; Kia
400 ~ Bones: Femur; Tibia; Rib ~ Organs: Liver; Spleen; Pancreas ~ Muscles: Bicep; Quad; Hamstring ~ Teeth: Molar; Incisor; Canine ~ Canine is also a dog.
200 ~ Tropical fruit: Mango; Papaya; Guava ~ Berries: Raspberry; Blackberry; Cranberry ~ Citrus: Grapefruit; Lime; Tangerine ~ Stone fruit: Peach; Plum; Cherry ~ BlackBerry was a phone.
400 ~ Tech named after fruit: Apple; BlackBerry; Raspberry Pi ~ Nuts: Cashew; Pecan; Almond ~ Hot peppers: Jalapeño; Habanero; Scotch Bonnet ~ Spices: Allspice; Paprika; Turmeric ~ Scotch Bonnet sounds like a hat.
200 ~ Ocean animals: Octopus; Dolphin; Stingray ~ Backyard birds: Robin; Cardinal; Blue Jay ~ Bugs: Ladybug; Firefly; Cricket ~ Reptiles: Iguana; Gecko; Turtle ~ Cricket is a sport. Cardinal is a team.
400 ~ Basketball: Dunk; Rebound; Free Throw ~ Football: Touchdown; Blitz; Punt ~ Baseball: Bunt; Strike; Home Run ~ Boxing: Jab; Uppercut; Knockout ~ Bunt and Punt.
400 ~ Kings of Comedy: Steve Harvey; Cedric; Bernie Mac ~ In Living Color cast: Jamie Foxx; Jim Carrey; Damon Wayans ~ SNL stars: Eddie Murphy; Tracy Morgan; Kenan Thompson ~ Talk show hosts: Arsenio; Oprah; Wendy ~ Steve Harvey hosts talk shows too, but he's a King of Comedy.
200 ~ Board games: Monopoly; Scrabble; Sorry! ~ Card games for kids: Uno; Old Maid; Crazy Eights ~ Yard games: Cornhole; Horseshoes; Ladder Toss ~ Playground games: Red Light Green Light; Freeze Tag; Simon Says ~ Sorry! is a board game.
600 ~ On a Monopoly board: Boardwalk; Park Place; Free Parking ~ In Scrabble: Triple Word; Rack; Blank ~ Chess pieces: Bishop; Rook; Knight ~ Rooms in Clue: Conservatory; Ballroom; Library ~ Free Parking is not Free Space.
400 ~ At a wedding: Bouquet; Garter; Veil ~ At a baby shower: Diaper Cake; Onesie; Rattle ~ At a graduation: Cap; Gown; Tassel ~ At a birthday: Candles; Piñata; Balloons
200 ~ Summer holidays: Memorial Day; Juneteenth; July 4th ~ Fall holidays: Labor Day; Veterans Day; Thanksgiving ~ Winter holidays: New Year's Day; MLK Day; Presidents' Day ~ Not days off: Valentine's Day; Halloween; Mother's Day ~ Labor Day is in September.
400 ~ Press ___: Release; Conference; Box ~ Fire ___: Drill; Truck; Place ~ Back ___: Pack; Bone; Yard ~ Hand ___: Shake; Bag; Writing ~ Backfire and firewall don't count here.
200 ~ Things with a shell: Turtle; Egg; Taco ~ Things with a ring: Phone; Saturn; Boxing ~ Things with a trunk: Elephant; Car; Tree ~ Things with a bill: Duck; Platypus; Restaurant ~ Saturn has rings.
400 ~ Known by one name: Prince; Drake; Cher ~ First Ladies: Michelle; Hillary; Melania ~ Black authors: Morrison; Angelou; Baldwin ~ Olympians: Biles; Bolt; Phelps ~ Prince is also royalty.
200 ~ Ice cream flavors: Butter Pecan; Rocky Road; Cookies and Cream ~ Kool-Aid flavors: Tropical Punch; Grape; Black Cherry ~ Doritos flavors: Cool Ranch; Nacho Cheese; Spicy Sweet Chili ~ Gatorade flavors: Cool Blue; Glacier Freeze; Lemon-Lime ~ Cool Ranch and Cool Blue.
200 ~ At the beach: Sunscreen; Boogie Board; Cooler ~ At the pool: Noodle; Diving Board; Lifeguard ~ Camping: Tent; S'mores; Sleeping Bag ~ At the park: Swings; Slide; Seesaw ~ Boogie Board and Diving Board.
400 ~ Luxury brands: Gucci; Prada; Louis Vuitton ~ Streetwear: Supreme; Off-White; BAPE ~ Sneaker stores: Foot Locker; Champs; Finish Line ~ Jewelers: Kay; Zales; Tiffany ~ Supreme sounds like the Supremes.
200 ~ Cookout desserts: Banana Pudding; Peach Cobbler; Pound Cake ~ Girl Scout cookies: Thin Mints; Samoas; Tagalongs ~ Halloween candy: Tootsie Roll; Smarties; Dum Dums ~ Bakery pastries: Croissant; Danish; Éclair ~ Danish is also a nationality.
200 ~ Caribbean countries: Jamaica; Haiti; Trinidad ~ African countries: Ghana; Nigeria; Kenya ~ South American countries: Brazil; Colombia; Guyana ~ Central American countries: Panama; Belize; Honduras ~ Guyana is in South America, with Caribbean culture.
400 ~ Capital cities: Kingston; Accra; Nairobi ~ Currencies: Peso; Rand; Naira ~ Languages: Patois; Creole; Swahili ~ Dishes: Jollof Rice; Roti; Pupusa ~ Kingston is also in New York.
200 ~ Strings: Violin; Cello; Banjo ~ Brass: Trumpet; Tuba; Trombone ~ Woodwinds: Flute; Clarinet; Saxophone ~ Percussion: Congas; Tambourine; Xylophone
400 ~ Hip-hop styles: Go-Go; Trap; Drill ~ Jamaican music: Reggae; Dancehall; Ska ~ Latin music: Salsa; Bachata; Reggaeton ~ Old-school sounds: Jazz; Blues; Doo-Wop ~ Reggaeton and Reggae. Salsa is a sauce; Drill is a tool.
600 ~ The Smiths: Will; Jada; Jaden ~ The Knowles: Beyoncé; Solange; Tina ~ The Obamas: Barack; Michelle; Sasha ~ The Winans: BeBe; CeCe; Marvin ~ Michelle and Marvin both feel like they belong elsewhere.
400 ~ Things you spill: Tea; Beans; Milk ~ Things you throw: Shade; Fit; Party ~ Things you drop: Mic; Beat; Album ~ Things you pop: Collar; Wheelie; Bottle ~ Spill the tea.
200 ~ Dog breeds: Pit Bull; Chihuahua; Husky ~ Cat breeds: Siamese; Persian; Sphynx ~ Pet fish: Goldfish; Betta; Guppy ~ Small pets: Hamster; Gerbil; Ferret
400 ~ Sweet ___: Tooth; Heart; Pea ~ Sour ___: Cream; Grapes; Dough ~ Hot ___: Dog; Comb; Pocket ~ Bitter ___: Melon; End; Pill ~ Hot Comb.
400 ~ Famous Robinsons: Jackie; Smokey; Sugar Ray ~ Famous Williamses: Serena; Venus; Pharrell ~ Famous Jacksons: Samuel L.; Jesse; Bo ~ Famous Johnsons: Magic; Dwayne; Boris ~ Venus is a planet; Magic is a team.
200 ~ Living room: Couch; Coffee Table; Recliner ~ Bathroom: Shower Curtain; Toilet; Bath Mat ~ Bedroom: Dresser; Nightstand; Headboard ~ Kitchen: Fridge; Stove; Microwave
400 ~ Grandma covered it in plastic: Sofa; Lampshade; Remote Control ~ Grandma's candy dish: Butterscotch; Starlight Mints; Werther's ~ Grandma's kitchen: Cast-Iron Skillet; Grease Can; Cookie Tin ~ Grandma's shows: The Price Is Right; Wheel of Fortune; Jeopardy! ~ The cookie tin holds sewing supplies.
200 ~ Game shows: Family Feud; Deal or No Deal; Press Your Luck ~ Reality shows: Survivor; Big Brother; The Bachelor ~ Talent shows: American Idol; The Voice; Showtime at the Apollo ~ Cooking shows: Chopped; Top Chef; Iron Chef ~ The Apollo is also a NASA program.
400 ~ Monthly bills: Rent; Car Note; Light Bill ~ Credit score factors: Utilization; Payment History; Hard Inquiry ~ Tax forms and terms: W-2; 1099; Refund ~ On a pay stub: Gross; Net; Direct Deposit ~ Net is also for fishing.
600 ~ Add S for an NBA team: Net; Sun; Buck ~ Add S for an NFL team: Jet; Giant; Ram ~ Add S for an MLB team: Met; Brave; Cub ~ Add S for an NHL team: Islander; Penguin; Flyer ~ Jets, Giants, Rams.
400 ~ Piece of ___: Cake; Advice; Jewelry ~ Out of ___: Pocket; Order; Line ~ Under the ___: Weather; Table; Radar ~ On the ___: House; Fence; Clock ~ On the house means free.
200 ~ Yellow things: Banana; School Bus; Taxi ~ Red things: Fire Truck; Stop Sign; Tomato ~ Green things: Grass; Shrek; Kermit ~ Blue things: Smurf; Cookie Monster; Sky
400 ~ Black superheroes: Black Panther; Storm; Static ~ Villains: Joker; Thanos; Lex Luthor ~ Sidekicks: Robin; Kid Flash; Bucky ~ Hero teams: Avengers; Justice League; X-Men ~ Storm is on the X-Men, but she's a hero here. Robin is a bird.
400 ~ New York City: Bodega; Stoop; Fire Escape ~ London: Double-Decker; Big Ben; Tube ~ Paris: Eiffel Tower; Louvre; Beret ~ Rome: Colosseum; Pantheon; Trevi Fountain ~ The Tube is London's subway.
200 ~ For the baby: Stroller; Crib; Bottle ~ For the toddler: Sippy Cup; Potty; Pull-Ups ~ For the teen: Curfew; Learner's Permit; Prom ~ For the grandparent: Medicare; Reading Glasses; Early Bird Special
400 ~ Patented by Black inventors: Traffic Signal; Ironing Board; Home Security System ~ Edison patents: Light Bulb; Phonograph; Kinetoscope ~ Invented by accident: Post-it Notes; Microwave Oven; Slinky ~ Invented in Japan: Emoji; Karaoke; Instant Noodles ~ Garrett Morgan, Sarah Boone, Marie Van Brittan Brown.
200 ~ On the dinner table: Placemat; Napkin; Salt Shaker ~ Silverware: Fork; Knife; Spoon ~ Serving dishes: Platter; Gravy Boat; Casserole Dish ~ Things you drink from: Mug; Goblet; Tumbler ~ Set the table!
400 ~ Table ___: Cloth; Spoon; Manners ~ Dinner ___: Party; Roll; Jacket ~ Kitchen ___: Sink; Cabinet; Island ~ Dish ___: Washer; Towel; Network ~ Spoon sits on the table too.
200 ~ Basketball legends: LeBron; Kobe; Shaq ~ Tennis legends: Serena; Coco; Ashe ~ Golf legends: Tiger; Jack; Arnold ~ Track legends: Usain; Flo-Jo; Carl ~ Tiger is an animal.
200 ~ Sneaker brands: Nike; Adidas; Puma ~ Hat styles: Fitted; Snapback; Beanie ~ Jean fits: Skinny; Bootcut; Relaxed ~ Jackets: Bomber; Puffer; Windbreaker ~ Beanie Babies are not here.
400 ~ Things you run: Errand; Tab; Bath ~ Things you catch: Feelings; Flight; Cold ~ Things you break: Ice; Bread; Record ~ Things you pull: Strings; Muscle; All-Nighter ~ Break the ice.
200 ~ Pasta: Penne; Rigatoni; Ziti ~ Rice dishes: Jambalaya; Rice and Peas; Fried Rice ~ Soups and stews: Gumbo; Chicken Noodle; Pepper Pot ~ Sandwiches: Cheesesteak; Po' Boy; Reuben ~ Jambalaya and Gumbo are both Louisiana.
200 ~ In a classroom: Smartboard; Chalk; Globe ~ In an office: Stapler; Cubicle; Water Cooler ~ At the gym: Treadmill; Dumbbell; Locker ~ At the library: Stacks; Card Catalog; Librarian
600 ~ Famous Carters: Jimmy; Vince; Shawn ~ Famous Browns: James; Chris; Jim ~ Famous Washingtons: Denzel; Kerry; George ~ Famous Davises: Viola; Miles; Sammy ~ Shawn Carter is Jay-Z. Jim Brown played for Cleveland.
400 ~ Soul ___: Food; Train; Mate ~ Hip ___: Hop; Flask; Bone ~ Block ___: Party; Buster; Chain ~ House ___: Arrest; Plant; Warming ~ Block Party, not House Party.
200 ~ In a lunchbox: Juice Box; Lunchables; Fruit Cup ~ In a first-aid kit: Band-Aid; Gauze; Peroxide ~ In a toolbox: Hammer; Screwdriver; Tape Measure ~ In a makeup bag: Lip Gloss; Mascara; Eyeliner
`;

function parse(line: string): LinkPuzzle {
  const parts = line.split(' ~ ').map((p) => p.trim());
  const v = Number(parts[0]);
  if (v !== 200 && v !== 400 && v !== 600) throw new Error(`Bad value: ${line}`);
  const groups = parts.slice(1, 5).map((g) => {
    const cut = g.indexOf(': ');
    return { link: g.slice(0, cut), items: g.slice(cut + 2).split('; ').map((i) => i.trim()) };
  });
  return { v, groups, herring: parts[5] ?? '' };
}

export const MORE_PUZZLES: LinkPuzzle[] = RAW.trim().split('\n').map(parse);
