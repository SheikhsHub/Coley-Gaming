/**
 * More Hidden Link puzzles, written compactly: one puzzle per line,
 * `value ~ link: item; item; item ~ (four groups) ~ authoring note`.
 * Groups go from easiest to hardest. Many groups come from the owner's own
 * puzzle vault, cut to the three best items; the rest are written for All Here.
 */
import type { LinkPuzzle } from './puzzles';

const RAW = `
200 ~ Grandparent nicknames: Nana; Granny; Pops ~ Family palindromes: Dad; Mum; Sis ~ Baby-shower gifts: Bib; Bottle; Booties ~ ___ Shower: Bridal; April; Meteor ~ Pops could pass for a dad; Sis reads the same both ways.
200 ~ ___ Chicken: Stew; Curry; Fried ~ ___ Out: Call; Chill; Strike ~ ___ Ring: Engagement; Promise; Mood ~ ___ Day: Labor; Memorial; Wedding ~ Wedding ring works too, but the ring group is already full.
200 ~ Gardening tools: Wheelbarrow; Rake; Hose ~ ___ Bag: Doggy; Shopping; Sand ~ Rodeo words: Cowgirl; Rope; Boots ~ Social media actions: Follows; Likes; Shares ~ Rope could tie up a garden; here it belongs to the rodeo.
200 ~ Pixar films: Toy Story; Finding Nemo; Up ~ Tom Hanks films: Forrest Gump; Cast Away; Big ~ Steven Spielberg films: Jaws; E.T.; Jurassic Park ~ Will Smith films: Hancock; Men in Black; I Am Legend ~ Tom Hanks voices Woody, but Toy Story is Pixar's.
200 ~ Natural hairstyles: Afro; Cornrows; Locs ~ HBCUs: Howard; Spelman; Morehouse ~ Hair-care brands: Cantu; ORS; Blue Magic ~ Hair coverings: Bonnet; Wrap; Cap ~ Cap sounds like graduation day at Howard.
200 ~ Reggae legends: Bob Marley; Peter Tosh; Jimmy Cliff ~ Jamaican plates: Curry Goat; Rice and Peas; Escovitch Fish ~ Wedding planning: Invitations; Seating Chart; Registry ~ Anagrams of LISTEN: Silent; Enlist; Inlets ~ Silent uses the same six letters as Listen.
200 ~ Baseball words: Pitch; Diamond; Plate ~ Music words: Note; Scale; Rest ~ Jewelry words: Band; Clasp; Stud ~ Table settings: Fork; Spoon; Saucer ~ Band could be music and Diamond could be jewelry.
200 ~ Uber rides: UberX; UberXL; Comfort ~ Ways to get a car: Lease; Finance; Auction ~ Agreements: Terms; Vow; Pact ~ Ways to quit: Withdraw; Leave; Forfeit ~ Leave sounds like Lease, one letter off.
200 ~ Superhero gear: Shield; Hammer; Lasso ~ Avengers' last names: Stark; Rogers; Banner ~ DC cities: Gotham; Metropolis; Central City ~ Marvel films: Iron Man; Thor; Black Panther ~ The Hammer is Thor's, but Thor is the film.
400 ~ Palindromes: Race Car; Rotator; Level ~ Hidden RAT: Strategy; Grate; Separation ~ Starts with a pronoun: Iron; Hear; User ~ Hidden EAR: Beard; Gear; Pear ~ Hear hides EAR too, but it starts with HE.
400 ~ Starts with a number: Oneself; Twofold; Fourth ~ Ends with a body part: Earlobe; Backbone; Sweetheart ~ Hidden animals: Foxtrot; Dandelion; Coward ~ Hidden directions: Support; Sundown; Leftover ~ Foxtrot is also a dance.
400 ~ Birds that are verbs: Crane; Duck; Swallow ~ ___ Parent: Co; God; Step ~ Animal minus its last letter: Badge; Came; Rabbi ~ State abbreviations that are words: Me; Ok; Pa ~ Pa is a parent, but here it is Pennsylvania.
400 ~ ___ Moon: Honey; Blue; Harvest ~ ___ Board: Mother; Skate; Chess ~ A new word backwards: Diaper; Drawer; Stressed ~ Hidden number: Stone; Freight; Attend ~ Stressed backwards is desserts.
400 ~ ___ Case: Book; Suit; Lower ~ ___ Work: Frame; Paper; Clock ~ Silent first letter: Knight; Wrist; Gnome ~ Add S to the front: Car; Tar; Pin ~ Paperwork and Bookcase; Scar, Star and Spin.
400 ~ Sound like letters: Are; Why; Tea ~ Anagrams of STONE: Notes; Onset; Tones ~ Palindromes: Deified; Reviver; Repaper ~ Sound like pronouns: Eye; Ewe; Wee ~ Eye sounds like the letter I as well.
400 ~ Ballroom dances: Waltz; Tango; Quickstep ~ Latin dances: Samba; Rumba; Cha-Cha ~ Animal dances: Bunny Hop; Chicken Dance; Turkey Trot ~ ___ Step: Box; Two; Lock ~ Two-step is a dance on its own.
400 ~ Boxing moves: Bob; Weave; Roll ~ Ways to lose your footing: Slip; Trip; Tumble ~ Fasteners: Clip; Snap; Hook ~ Tall tales: Yarn; Tale; Fib ~ A hook is a punch, and a slip is a boxing move.
400 ~ Mariah Carey songs: Honey; Butterfly; Heartbreaker ~ Beyoncé songs: Halo; Formation; Irreplaceable ~ Bad Boy Records acts: Biggie; Mase; 112 ~ JAY-Z album endings: Doubt; Blueprint; Grail ~ Butterfly is also a dance.
400 ~ Ways to follow: Chase; Pursue; Trail ~ Football plays: Spike; Blitz; Screen ~ Stock moves: Sell; Spread; Split ~ ___day: May; Sun; Hump ~ Chase is a bank too.
400 ~ Things with keys: Lock; Keyboard; Piano ~ Things with shells: Turtle; Taco; Egg ~ Things with scales: Fish; Snake; Dragon ~ Things that bark: Tree; Dog; Seal ~ A piano has scales, but it also has keys.
400 ~ Card games: Spades; Hearts; Go Fish ~ Board games: Chess; Checkers; Sorry ~ Dice games: Yahtzee; Farkle; Bunco ~ Kitchen tools: Whisk; Ladle; Spatula ~ Spades is also a garden tool.
400 ~ Breakfast foods: Waffle; Pancake; Grits ~ Ways to cook an egg: Scrambled; Poached; Sunny-Side Up ~ Coffee orders: Latte; Mocha; Cappuccino ~ Pancake toppings: Syrup; Butter; Berries ~ Grits and waffles want butter too.
400 ~ Planets: Venus; Jupiter; Neptune ~ Candy bars: Mars; Snickers; Milky Way ~ Car brands: Saturn; Mercury; Tesla ~ In the night sky: Star; Comet; Moon ~ Mars, Saturn and Mercury are planets too.
400 ~ In a pencil case: Eraser; Ruler; Glue Stick ~ In a first-aid kit: Bandage; Gauze; Tweezers ~ In a toolbox: Wrench; Pliers; Tape Measure ~ In a lunchbox: Sandwich; Juice Box; Apple ~ A ruler and a tape measure both measure; only one fits a pencil case.
600 ~ Equals −4: −2²; 8 − 3 × 4; −12 ÷ 3 ~ Equals 0: 5² − 25; √49 − 7; 3/4 − 6/8 ~ Equals 3: √81 ÷ 3; 2³ − 5; 9 × 1/3 ~ Equals 9: (−3)²; 6 + 12 ÷ 4; √(36 + 45) ~ −2² is −4, not 4: the square comes first.
600 ~ Contronyms: Cleave; Sanction; Dust ~ Silent B: Lamb; Thumb; Debt ~ Silent L: Salmon; Calm; Walk ~ Silent W: Sword; Answer; Wreck ~ A contronym means its own opposite: dust a cake, dust a shelf.
600 ~ Hidden countries: Woman; Perusal; Piranha ~ Hidden colors: Credit; Untangle; Marigold ~ Hidden body parts: Charming; Shipping; Clipper ~ Hidden relatives: Sonnet; Unclear; Bromide ~ Oman, Peru, Iran; red, tan, gold; arm, hip, lip; son, uncle, bro.
600 ~ Before FLY: Butter; Dragon; Fire ~ Before FISH: Gold; Star; Cat ~ Before BIRD: Humming; Blue; Mocking ~ Before BUG: Lady; Bed; Litter ~ Fire could be a bug, and Cat could be a bird.
600 ~ You can break it: Record; News; Ice ~ You can catch it: Cold; Breath; Bus ~ You can throw it: Shade; Party; Fit ~ You can spill it: Beans; Tea; Milk ~ You can catch a break, but Record is broken.
600 ~ ___ Light: Moon; Flash; Spot ~ ___ Ball: Basket; Foot; Snow ~ ___ Man: Post; Mail; Super ~ ___ Cake: Cheese; Carrot; Pan ~ Snowman works, but the man group is already full.
600 ~ Things with tails: Comet; Kite; Tuxedo ~ Things with heads: Lettuce; Hammer; Nail ~ Things with eyes: Needle; Potato; Hurricane ~ Things with teeth: Comb; Saw; Zipper ~ A comet's tail, a hurricane's eye.
600 ~ Animals spelled backward: Tab; Tar; Flow ~ Body part plus a letter: Earn; Shine; Handy ~ Fruit plus a letter: Pearl; Plump; Limey ~ Tool plus a letter: Shoe; Brake; Snail ~ A snail is an animal, but it hides a nail.
200 ~ Cookout sides: Potato Salad; Mac and Cheese; Baked Beans ~ Cookout drinks: Kool-Aid; Sweet Tea; Lemonade ~ At the grill: Tongs; Spatula; Charcoal ~ Cookout card games: Spades; Bid Whist; Tonk ~ Ask who made the potato salad.
400 ~ Line dances: Electric Slide; Wobble; Cupid Shuffle ~ '80s and '90s dances: Running Man; Roger Rabbit; Cabbage Patch ~ 2000s dance crazes: Soulja Boy; Stanky Leg; Dougie ~ Jamaican dances: Willie Bounce; Bogle; Butterfly ~ Cupid Shuffle sounds like the reindeer.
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
400 ~ The Proud Family: Penny; Suga Mama; Oscar ~ Arthur: Arthur; D.W.; Grandma Thora ~ Bluey: Bluey; Bingo; Bandit ~ The Simpsons kids: Bart; Lisa; Maggie ~ Suga Mama and Grandma Thora are both grandparents.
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
