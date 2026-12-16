/**
 * Clock Clash card packs. Text only: a prompt, its answer, other accepted
 * spellings (never offered as wrong choices), and for symbols a hint that
 * tells apart glyphs with more than one meaning (F: fluorine, farad, force).
 * Times tables and Roman numerals are generated, with near-miss wrong answers.
 */

/** [prompt, answer, also right?, hint?] */
type Row = [string, string, string[]?, string?];

export interface Card {
  q: string;
  a: string;
  alt: string[];
  hint?: string;
  /** Near-miss wrong answers (generated packs); otherwise wrong answers come from the pack. */
  wrong?: string[];
  /** Picture cards: the image to show instead of the prompt text. */
  img?: string;
}

export interface Pack {
  id: PackId;
  label: string;
  /** Shown above each prompt. */
  ask: string;
  cards: Card[];
}

import { PICTURE_PACKS } from './picturePacks';
import { WORD_IDS, PICTURE_IDS, PACK_IDS, type PackId } from './packIndex';
import { RIDDLES } from '../riddles/riddles';
import { bank as THINK_TWICE_BANK } from '../thinktwice/bank';
export { WORD_IDS, PICTURE_IDS, PACK_IDS, type PackId };

const rows = (list: Row[], hint?: string): Card[] => list.map(([q, a, alt = [], h]) => ({ q, a, alt, hint: h || hint }));

const PHRASE: Row[] = [
  ['A blessing in _____', 'disguise'], ['The ball is in your _____', 'court'], ['Hit the nail on the _____', 'head'],
  ['A picture is worth a thousand _____', 'words'], ['When it rains, it _____', 'pours'], ['Break the _____', 'ice'],
  ['Let the cat out of the _____', 'bag'], ["Don't count your chickens before they _____", 'hatch'], ['The early bird catches the _____', 'worm'],
  ['Actions speak louder than _____', 'words'], ['Better late than _____', 'never'], ["Don't judge a book by its _____", 'cover'],
  ['Every cloud has a silver _____', 'lining'], ['Once in a blue _____', 'moon'], ['An apple a day keeps the doctor _____', 'away'],
  ['Kill two birds with one _____', 'stone'], ['Birds of a feather flock _____', 'together'], ['The grass is always greener on the other _____', 'side'],
  ['It takes two to _____', 'tango'], ['No pain, no _____', 'gain'], ['Practice makes _____', 'perfect'],
  ["Time flies when you're having _____", 'fun'], ['A watched pot never _____', 'boils'], ['Keep your friends close and your enemies _____', 'closer'],
  ["Don't put all your eggs in one _____", 'basket'], ["Don't cry over spilled _____", 'milk'], ["There's no place like _____", 'home'],
  ["Two wrongs don't make a _____", 'right'], ['What goes around comes _____', 'around'], ['The squeaky wheel gets the _____', 'grease'],
  ["You can lead a horse to water, but you can't make it _____", 'drink'], ['All that glitters is not _____', 'gold'], ['Slow and steady wins the _____', 'race'],
  ['Bite the _____', 'bullet'], ['Beat around the _____', 'bush'], ['Spill the _____', 'beans'], ['Under the _____', 'weather'],
  ['Piece of _____', 'cake'], ['Cost an arm and a _____', 'leg'], ["Pull someone's _____", 'leg'], ['On cloud _____', 'nine', ['9']],
  ['Out of the _____', 'blue'], ['Cold _____', 'shoulder'], ['Burn the midnight _____', 'oil'], ['Through thick and _____', 'thin'],
  ['Go the extra _____', 'mile'], ['Get cold _____', 'feet'], ['Put your best foot _____', 'forward'], ['Back to the drawing _____', 'board'],
  ['The last _____', 'straw'], ['Put a sock in _____', 'it'], ['Face the _____', 'music'], ['Speak of the _____', 'devil'],
  ['When pigs _____', 'fly'], ['Raining cats and _____', 'dogs'], ['Get your ducks in a _____', 'row'], ['Hold your _____', 'horses'],
  ['Take it with a grain of _____', 'salt'], ['Cut to the _____', 'chase'], ['In the blink of an _____', 'eye'],
  ["Don't bite the hand that _____ you", 'feeds'], ['Keep your eyes on the _____', 'prize'], ['Read between the _____', 'lines'],
  ['At the drop of a _____', 'hat'], ['On the tip of my _____', 'tongue'], ['Put your money where your mouth _____', 'is'],
  ['The elephant in the _____', 'room'], ['A fish out of _____', 'water'], ['Like a bull in a china _____', 'shop'],
  ['Go out on a _____', 'limb'], ['By the skin of your _____', 'teeth'], ['Take the bull by the _____', 'horns'],
  ['Pull yourself up by your _____', 'bootstraps'], ['Make a mountain out of a _____', 'molehill'], ["Don't rock the _____", 'boat'],
  ['Cross that bridge when we come to _____', 'it'], ['Too many cooks spoil the _____', 'broth'], ['The pen is mightier than the _____', 'sword'],
  ["There's a method to the _____", 'madness'], ["Rome wasn't built in a _____", 'day'], ["Where there's smoke, there's _____", 'fire'],
  ['A penny saved is a penny _____', 'earned'], ['Absence makes the heart grow _____', 'fonder'], ['Haste makes _____', 'waste'],
  ['Honesty is the best _____', 'policy'], ['Necessity is the mother of _____', 'invention'], ["Don't look a gift horse in the _____", 'mouth'],
  ["You can't make an omelet without breaking _____", 'eggs'], ['Beauty is in the eye of the _____', 'beholder'], ['Look before you _____', 'leap'],
  ['Hope for the best, prepare for the _____', 'worst'], ["If it ain't broke, don't _____ it", 'fix'], ['Let sleeping dogs _____', 'lie'],
  ['Blood is thicker than _____', 'water'], ['Good things come to those who _____', 'wait'], ['If the shoe fits, _____ it', 'wear'],
  ['You reap what you _____', 'sow'], ['Nothing ventured, nothing _____', 'gained'], ['The proof is in the _____', 'pudding'],
  ['Fortune favors the _____', 'bold', ['brave']], ["Money doesn't grow on _____", 'trees'], ['Knowledge is _____', 'power'],
  ['Keep your chin _____', 'up'], ['Break a _____', 'leg'], ['Caught red-_____', 'handed'], ['Barking up the wrong _____', 'tree'],
  ["That's the way the cookie _____", 'crumbles'], ["Don't throw the baby out with the _____", 'bathwater'], ['The devil is in the _____', 'details'],
  ['The best of both _____', 'worlds'], ['Ignorance is _____', 'bliss'], ['Let bygones be _____', 'bygones'], ['Time heals all _____', 'wounds'],
  ['Out of sight, out of _____', 'mind'], ['Easy come, easy _____', 'go'], ['Live and let _____', 'live'],
  ['All good things must come to an _____', 'end'], ['Great minds think _____', 'alike'],
];

const ACRONYMS: Row[] = [
  ['NYPD', 'New York City Police Department', ['New York Police Department']], ['FDNY', 'Fire Department of the City of New York', ['New York City Fire Department']],
  ['EPA', 'Environmental Protection Agency'], ['DOE', 'Department of Energy'], ['DOJ', 'Department of Justice'], ['DOD', 'Department of Defense'],
  ['DHS', 'Department of Homeland Security'], ['SEC', 'Securities and Exchange Commission'], ['FTC', 'Federal Trade Commission'],
  ['FCC', 'Federal Communications Commission'], ['DEA', 'Drug Enforcement Administration'], ['ICE', 'Immigration and Customs Enforcement'],
  ['CBP', 'Customs and Border Protection'], ['VA', 'Veterans Affairs'], ['SSA', 'Social Security Administration'], ['HUD', 'Housing and Urban Development'],
  ['OSHA', 'Occupational Safety and Health Administration'], ['OPEC', 'Organization of the Petroleum Exporting Countries'], ['IMF', 'International Monetary Fund'],
  ['WTO', 'World Trade Organization'], ['UN', 'United Nations'], ['EU', 'European Union'], ['AU', 'African Union'], ['CARICOM', 'Caribbean Community'],
  ['NAACP', 'National Association for the Advancement of Colored People'], ['ACLU', 'American Civil Liberties Union'], ['YMCA', "Young Men's Christian Association"],
  ['AARP', 'American Association of Retired Persons'], ['PETA', 'People for the Ethical Treatment of Animals'],
  ['ASPCA', 'American Society for the Prevention of Cruelty to Animals'], ['AAA', 'American Automobile Association'], ['MLK', 'Martin Luther King'],
  ['JFK', 'John Fitzgerald Kennedy', ['John F Kennedy']], ['FDR', 'Franklin Delano Roosevelt', ['Franklin D Roosevelt']], ['LAX', 'Los Angeles International Airport'],
  ['MTA', 'Metropolitan Transportation Authority'], ['PATH', 'Port Authority Trans-Hudson'], ['LIRR', 'Long Island Rail Road'], ['NJ', 'New Jersey'],
  ['NYC', 'New York City'], ['USA', 'United States of America'], ['UK', 'United Kingdom'], ['UAE', 'United Arab Emirates'],
  ['PTO', 'Paid Time Off'], ['PTA', 'Parent Teacher Association'], ['PPE', 'Personal Protective Equipment'], ['P&L', 'Profit and Loss'],
  ['S&P', "Standard and Poor's"], ['EBITDA', 'Earnings Before Interest, Taxes, Depreciation and Amortization'], ['COGS', 'Cost of Goods Sold'],
  ['AR', 'Accounts Receivable'], ['AP', 'Accounts Payable'], ['CPA', 'Certified Public Accountant'], ['CFP', 'Certified Financial Planner'],
  ['ACH', 'Automated Clearing House'], ['EFT', 'Electronic Funds Transfer'], ['HELOC', 'Home Equity Line of Credit'], ['LTV', 'Loan to Value'],
  ['ARM', 'Adjustable Rate Mortgage'], ['DTI', 'Debt to Income'], ['M&A', 'Mergers and Acquisitions'], ['CRM', 'Customer Relationship Management'],
  ['B2B', 'Business to Business'], ['B2C', 'Business to Consumer'], ['POS', 'Point of Sale'], ['SKU', 'Stock Keeping Unit'], ['UPC', 'Universal Product Code'],
  ['BOGO', 'Buy One Get One'], ['MSRP', "Manufacturer's Suggested Retail Price"], ['R&D', 'Research and Development'], ['SOP', 'Standard Operating Procedure'],
  ['NDA', 'Non Disclosure Agreement'], ['QA', 'Quality Assurance'], ['QC', 'Quality Control'], ['IT', 'Information Technology'], ['OS', 'Operating System'],
  ['GUI', 'Graphical User Interface'], ['UX', 'User Experience'], ['UI', 'User Interface'], ['CSS', 'Cascading Style Sheets'], ['SQL', 'Structured Query Language'],
  ['XML', 'Extensible Markup Language'], ['JSON', 'JavaScript Object Notation'], ['DNS', 'Domain Name System'], ['IP', 'Internet Protocol'],
  ['ISP', 'Internet Service Provider'], ['LAN', 'Local Area Network'], ['WAN', 'Wide Area Network'], ['NFC', 'Near Field Communication'],
  ['RFID', 'Radio Frequency Identification'], ['MFA', 'Multi-Factor Authentication'], ['2FA', 'Two-Factor Authentication'], ['OTP', 'One-Time Password'],
  ['JPEG', 'Joint Photographic Experts Group'], ['TIFF', 'Tagged Image File Format'], ['SVG', 'Scalable Vector Graphics'], ['OCR', 'Optical Character Recognition'],
  ['SaaS', 'Software as a Service'], ['GPT', 'Generative Pre-trained Transformer'], ['LLM', 'Large Language Model'], ['ML', 'Machine Learning'],
  ['NLP', 'Natural Language Processing'], ['IoT', 'Internet of Things'], ['FPS', 'Frames Per Second'], ['RPG', 'Role Playing Game'],
  ['MMO', 'Massively Multiplayer Online'], ['NPC', 'Non Player Character'], ['AFK', 'Away From Keyboard'], ['GG', 'Good Game'], ['MVP', 'Most Valuable Player'],
  ['NBA', 'National Basketball Association'], ['PGA', "Professional Golfers' Association"], ['NASCAR', 'National Association for Stock Car Auto Racing'],
  ['IOC', 'International Olympic Committee'], ['WWE', 'World Wrestling Entertainment'], ['WBC', 'World Boxing Council'], ['F1', 'Formula One'],
  ['VAR', 'Video Assistant Referee'], ['ENT', 'Ear Nose and Throat'], ['ER', 'Emergency Room'], ['RN', 'Registered Nurse'], ['CNA', 'Certified Nursing Assistant'],
  ['NP', 'Nurse Practitioner'], ['MD', 'Doctor of Medicine', ['Medical Doctor']], ['OTC', 'Over the Counter'], ['Rx', 'Prescription'], ['BP', 'Blood Pressure'],
  ['BPM', 'Beats Per Minute'], ['EKG', 'Electrocardiogram'], ['EEG', 'Electroencephalogram'], ['CT', 'Computed Tomography'], ['BMI', 'Body Mass Index'],
  ['COPD', 'Chronic Obstructive Pulmonary Disease'], ['RSV', 'Respiratory Syncytial Virus'], ['ALS', 'Amyotrophic Lateral Sclerosis'], ['MS', 'Multiple Sclerosis'],
  ['OT', 'Occupational Therapy'], ['PT', 'Physical Therapy'], ['GI', 'Gastrointestinal'], ['GPA', 'Grade Point Average'], ['GED', 'General Educational Development'],
  ['SAT', 'Scholastic Assessment Test', ['Scholastic Aptitude Test']], ['ACT', 'American College Testing'], ['STEM', 'Science Technology Engineering and Mathematics'],
  ['STEAM', 'Science Technology Engineering Arts and Mathematics'], ['IEP', 'Individualized Education Program'], ['ESL', 'English as a Second Language'],
  ['ELA', 'English Language Arts'], ['PE', 'Physical Education'], ['IB', 'International Baccalaureate'], ['BS', 'Bachelor of Science'], ['BA', 'Bachelor of Arts'],
  ['MBA', 'Master of Business Administration'], ['PhD', 'Doctor of Philosophy'], ['G.O.A.T.', 'Greatest of All Time'], ['RIP', 'Rest in Peace'], ['PS', 'Postscript'],
  ['PSA', 'Public Service Announcement'], ['OOTD', 'Outfit of the Day'], ['DM', 'Direct Message'], ['AM', 'Ante Meridiem', ['Before noon']], ['DND', 'Do Not Disturb'],
  ['T&C', 'Terms and Conditions'], ['CC', 'Carbon Copy'], ['BCC', 'Blind Carbon Copy'], ['TL;DR', "Too Long Didn't Read"], ['ROFL', 'Rolling On the Floor Laughing'],
  ['JK', 'Just Kidding'], ['OMW', 'On My Way'], ['HBU', 'How About You'], ['NBD', 'No Big Deal'], ['IMO', 'In My Opinion'], ['TIA', 'Thanks In Advance'],
  ['TBT', 'Throwback Thursday'], ['WFH', 'Work From Home'], ['OOO', 'Out of Office'], ['EOD', 'End of Day'], ['COB', 'Close of Business'],
  ['EST', 'Eastern Standard Time'], ['PST', 'Pacific Standard Time'], ['GMT', 'Greenwich Mean Time'], ['UTC', 'Coordinated Universal Time'],
  ['NASA', 'National Aeronautics and Space Administration'], ['FBI', 'Federal Bureau of Investigation'], ['CIA', 'Central Intelligence Agency'],
  ['NFL', 'National Football League'], ['MLB', 'Major League Baseball'], ['NHL', 'National Hockey League'], ['WNBA', "Women's National Basketball Association"],
  ['UFC', 'Ultimate Fighting Championship'], ['FIFA', 'International Federation of Association Football', ['Fédération Internationale de Football Association']],
  ['NCAA', 'National Collegiate Athletic Association'], ['UNESCO', 'United Nations Educational, Scientific and Cultural Organization'],
  ['UNICEF', "United Nations International Children's Emergency Fund", ["United Nations Children's Fund"]], ['NATO', 'North Atlantic Treaty Organization'],
  ['WHO', 'World Health Organization'], ['CDC', 'Centers for Disease Control and Prevention'], ['FDA', 'Food and Drug Administration'],
  ['USDA', 'United States Department of Agriculture'], ['IRS', 'Internal Revenue Service'], ['DMV', 'Department of Motor Vehicles'],
  ['TSA', 'Transportation Security Administration'], ['FAA', 'Federal Aviation Administration'], ['USPS', 'United States Postal Service'],
  ['FEMA', 'Federal Emergency Management Agency'], ['NOAA', 'National Oceanic and Atmospheric Administration'], ['CPR', 'Cardiopulmonary Resuscitation'],
  ['MRI', 'Magnetic Resonance Imaging'], ['DNA', 'Deoxyribonucleic Acid'], ['RNA', 'Ribonucleic Acid'], ['ADHD', 'Attention Deficit Hyperactivity Disorder'],
  ['ICU', 'Intensive Care Unit'], ['CEO', 'Chief Executive Officer'], ['CFO', 'Chief Financial Officer'], ['COO', 'Chief Operating Officer'],
  ['CTO', 'Chief Technology Officer'], ['HR', 'Human Resources'], ['LLC', 'Limited Liability Company'], ['ROI', 'Return on Investment'],
  ['KPI', 'Key Performance Indicator'], ['GDP', 'Gross Domestic Product'], ['IPO', 'Initial Public Offering'], ['ATM', 'Automated Teller Machine', ['Automatic Teller Machine']],
  ['PIN', 'Personal Identification Number'], ['APR', 'Annual Percentage Rate'], ['APY', 'Annual Percentage Yield'], ['FDIC', 'Federal Deposit Insurance Corporation'],
  ['SBA', 'Small Business Administration'], ['USB', 'Universal Serial Bus'], ['HDMI', 'High-Definition Multimedia Interface'], ['CPU', 'Central Processing Unit'],
  ['GPU', 'Graphics Processing Unit'], ['RAM', 'Random Access Memory'], ['ROM', 'Read-Only Memory'], ['SSD', 'Solid-State Drive'], ['HDD', 'Hard Disk Drive'],
  ['PDF', 'Portable Document Format'], ['PNG', 'Portable Network Graphics'], ['GIF', 'Graphics Interchange Format'], ['HTML', 'Hypertext Markup Language'],
  ['HTTP', 'Hypertext Transfer Protocol'], ['URL', 'Uniform Resource Locator'], ['GPS', 'Global Positioning System'], ['VPN', 'Virtual Private Network'],
  ['API', 'Application Programming Interface'], ['AI', 'Artificial Intelligence'], ['VR', 'Virtual Reality'], ['SMS', 'Short Message Service'],
  ['SIM', 'Subscriber Identity Module'], ['QR', 'Quick Response'], ['LED', 'Light-Emitting Diode'], ['LCD', 'Liquid Crystal Display'],
  ['DVD', 'Digital Versatile Disc', ['Digital Video Disc']], ['CD', 'Compact Disc'], ['FAQ', 'Frequently Asked Questions'], ['ASAP', 'As Soon As Possible'],
  ['FYI', 'For Your Information'], ['DIY', 'Do It Yourself'], ['RSVP', 'Please respond', ["Répondez s'il vous plaît"]], ['ETA', 'Estimated Time of Arrival'],
  ['AKA', 'Also Known As'], ['TBD', 'To Be Determined', ['To Be Decided']], ['TBA', 'To Be Announced'], ['LOL', 'Laugh Out Loud', ['Laughing Out Loud']],
  ['BRB', 'Be Right Back'], ['BTW', 'By The Way'], ['IDK', "I Don't Know"], ['TMI', 'Too Much Information'], ['SMH', 'Shaking My Head'], ['TBH', 'To Be Honest'],
  ['ICYMI', 'In Case You Missed It'], ['FOMO', 'Fear Of Missing Out'], ['YOLO', 'You Only Live Once'], ['TGIF', "Thank Goodness It's Friday"],
  ['TTYL', 'Talk To You Later'], ['NVM', 'Never Mind'], ['IRL', 'In Real Life'], ['POV', 'Point Of View'], ['LMK', 'Let Me Know'], ['NGL', 'Not Gonna Lie'],
  ['BFF', 'Best Friends Forever'], ['VIP', 'Very Important Person'], ['TLC', 'Tender Loving Care'], ['OMG', 'Oh My Gosh'], ['PR', 'Public Relations'],
  ['TV', 'Television'], ['DJ', 'Disc Jockey'], ['UFO', 'Unidentified Flying Object'],
];

const M = 'Math';
const EL = 'Chemical element';
const SYMBOLS: Row[] = [
  ['+', 'Plus', [], M], ['−', 'Minus', [], M], ['×', 'Multiplication', ['Times'], M], ['÷', 'Division', [], M], ['≠', 'Not equal to', [], M],
  ['≈', 'Approximately equal to', [], M], ['<', 'Less than', [], M], ['>', 'Greater than', [], M], ['≤', 'Less than or equal to', [], M],
  ['≥', 'Greater than or equal to', [], M], ['±', 'Plus or minus', [], M], ['%', 'Percent', [], M], ['√', 'Square root', [], M], ['∛', 'Cube root', [], M],
  ['π', 'Pi', [], M], ['∞', 'Infinity', [], M], ['∑', 'Summation', ['Sigma', 'Sum'], M], ['∫', 'Integral', [], M], ['∂', 'Partial derivative', [], M],
  ['∇', 'Nabla', ['Del'], M], ['Δ', 'Delta', ['Change'], M], ['∈', 'Element of', ['Member of'], M], ['∉', 'Not an element of', [], M], ['⊂', 'Subset of', [], M],
  ['⊃', 'Superset of', [], M], ['∪', 'Union', [], M], ['∩', 'Intersection', [], M], ['∅', 'Empty set', [], M], ['∀', 'For all', [], M],
  ['∃', 'There exists', [], M], ['¬', 'Logical not', [], M], ['∧', 'Logical and', [], M], ['∨', 'Logical or', [], M], ['⇒', 'Implies', [], M],
  ['⇔', 'If and only if', [], M], ['∴', 'Therefore', [], M], ['∵', 'Because', [], M], ['⊥', 'Perpendicular', [], M], ['∥', 'Parallel', [], M],
  ['∠', 'Angle', [], M], ['°', 'Degree', [], M], ['ℕ', 'Natural numbers', [], M], ['ℤ', 'Integers', [], M], ['ℚ', 'Rational numbers', [], M],
  ['ℝ', 'Real numbers', [], M], ['ℂ', 'Complex numbers', [], M], ['|x|', 'Absolute value', [], M], ['n!', 'Factorial', [], M], ['x²', 'X squared', [], M],
  ['x³', 'X cubed', [], M], ['log', 'Logarithm', [], M], ['ln', 'Natural logarithm', [], M], ['sin', 'Sine', [], M], ['cos', 'Cosine', [], M],
  ['tan', 'Tangent', [], M], ['∝', 'Proportional to', [], M], ['lim', 'Limit', [], M], ['gcd', 'Greatest common divisor', ['Greatest common factor'], M],
  ['lcm', 'Least common multiple', [], M], ['≅', 'Congruent to', [], M], ['θ', 'Theta', [], 'Greek letter'], ['α', 'Alpha', [], 'Greek letter'],
  ['β', 'Beta', [], 'Greek letter'], ['γ', 'Gamma', [], 'Greek letter'], ['λ', 'Lambda', [], 'Greek letter'], ['μ', 'Mu', [], 'Greek letter'],
  ['σ', 'Sigma', [], 'Greek letter'], ['φ', 'Phi', [], 'Greek letter'], ['ω', 'Omega', [], 'Greek letter'], ['ε', 'Epsilon', [], 'Greek letter'],
  ['ρ', 'Rho', [], 'Greek letter'], ['τ', 'Tau', [], 'Greek letter'],
  ['H', 'Hydrogen', [], EL], ['He', 'Helium', [], EL], ['Li', 'Lithium', [], EL], ['Be', 'Beryllium', [], EL], ['B', 'Boron', [], EL], ['C', 'Carbon', [], EL],
  ['N', 'Nitrogen', [], EL], ['O', 'Oxygen', [], EL], ['F', 'Fluorine', [], EL], ['Ne', 'Neon', [], EL], ['Na', 'Sodium', [], EL], ['Mg', 'Magnesium', [], EL],
  ['Al', 'Aluminum', [], EL], ['Si', 'Silicon', [], EL], ['P', 'Phosphorus', [], EL], ['S', 'Sulfur', [], EL], ['Cl', 'Chlorine', [], EL], ['Ar', 'Argon', [], EL],
  ['K', 'Potassium', [], EL], ['Ca', 'Calcium', [], EL], ['Ti', 'Titanium', [], EL], ['Cr', 'Chromium', [], EL], ['Mn', 'Manganese', [], EL], ['Fe', 'Iron', [], EL],
  ['Co', 'Cobalt', [], EL], ['Ni', 'Nickel', [], EL], ['Cu', 'Copper', [], EL], ['Zn', 'Zinc', [], EL], ['As', 'Arsenic', [], EL], ['Br', 'Bromine', [], EL],
  ['Kr', 'Krypton', [], EL], ['Ag', 'Silver', [], EL], ['Sn', 'Tin', [], EL], ['I', 'Iodine', [], EL], ['Xe', 'Xenon', [], EL], ['Ba', 'Barium', [], EL],
  ['W', 'Tungsten', [], EL], ['Pt', 'Platinum', [], EL], ['Au', 'Gold', [], EL], ['Hg', 'Mercury', [], EL], ['Pb', 'Lead', [], EL], ['Rn', 'Radon', [], EL],
  ['Ra', 'Radium', [], EL], ['U', 'Uranium', [], EL], ['Pu', 'Plutonium', [], EL], ['Sb', 'Antimony', [], EL], ['Pd', 'Palladium', [], EL], ['Bi', 'Bismuth', [], EL],
  ['H₂O', 'Water', [], 'Chemical formula'], ['CO₂', 'Carbon dioxide', [], 'Chemical formula'], ['NaCl', 'Table salt', ['Sodium chloride'], 'Chemical formula'],
  ['CH₄', 'Methane', [], 'Chemical formula'], ['NH₃', 'Ammonia', [], 'Chemical formula'], ['NaHCO₃', 'Baking soda', ['Sodium bicarbonate'], 'Chemical formula'],
  ['C₆H₁₂O₆', 'Glucose', [], 'Chemical formula'], ['O₃', 'Ozone', [], 'Chemical formula'], ['CaCO₃', 'Calcium carbonate', [], 'Chemical formula'],
  ['km', 'Kilometer', [], 'Unit'], ['m', 'Meter', [], 'Unit'], ['cm', 'Centimeter', [], 'Unit'], ['mm', 'Millimeter', [], 'Unit'], ['kg', 'Kilogram', [], 'Unit'],
  ['g', 'Gram', [], 'Unit'], ['mg', 'Milligram', [], 'Unit'], ['L', 'Liter', [], 'Unit'], ['mL', 'Milliliter', [], 'Unit'], ['s', 'Second', [], 'Unit'],
  ['h', 'Hour', [], 'Unit'], ['Hz', 'Hertz', [], 'Unit'], ['GHz', 'Gigahertz', [], 'Unit'], ['N', 'Newton', [], 'Unit'], ['J', 'Joule', [], 'Unit'],
  ['W', 'Watt', [], 'Unit'], ['kW', 'Kilowatt', [], 'Unit'], ['V', 'Volt', [], 'Unit'], ['A', 'Ampere', ['Amp'], 'Unit'], ['Ω', 'Ohm', [], 'Unit'],
  ['F', 'Farad', [], 'Unit'], ['T', 'Tesla', [], 'Unit'], ['Pa', 'Pascal', [], 'Unit'], ['K', 'Kelvin', [], 'Unit'], ['°C', 'Degrees Celsius', [], 'Unit'],
  ['°F', 'Degrees Fahrenheit', [], 'Unit'], ['mph', 'Miles per hour', [], 'Unit'], ['km/h', 'Kilometers per hour', [], 'Unit'], ['rpm', 'Revolutions per minute', [], 'Unit'],
  ['dB', 'Decibel', [], 'Unit'], ['mol', 'Mole', [], 'Unit'], ['in', 'Inch', [], 'Unit'], ['ft', 'Foot', [], 'Unit'], ['yd', 'Yard', [], 'Unit'], ['mi', 'Mile', [], 'Unit'],
  ['lb', 'Pound', [], 'Unit'], ['oz', 'Ounce', [], 'Unit'], ['gal', 'Gallon', [], 'Unit'], ['qt', 'Quart', [], 'Unit'], ['pt', 'Pint', [], 'Unit'],
  ['kcal', 'Kilocalorie', [], 'Unit'], ['kWh', 'Kilowatt-hour', [], 'Unit'], ['m²', 'Square meter', [], 'Unit'], ['m³', 'Cubic meter', [], 'Unit'],
  ['rad', 'Radian', [], 'Unit'],
  ['F = ma', "Newton's second law", [], 'Physics equation'], ['E = mc²', 'Mass–energy equivalence', [], 'Physics equation'], ['V = IR', "Ohm's law", [], 'Physics equation'],
  ['P = IV', 'Electrical power', [], 'Physics equation'], ['v = d/t', 'Speed', [], 'Physics equation'], ['ρ = m/V', 'Density', [], 'Physics equation'],
  ['KE = ½mv²', 'Kinetic energy', [], 'Physics equation'], ['PE = mgh', 'Potential energy', [], 'Physics equation'],
  ['F', 'Force', [], 'Physics quantity'], ['m', 'Mass', [], 'Physics quantity'], ['a', 'Acceleration', [], 'Physics quantity'], ['v', 'Velocity', [], 'Physics quantity'],
  ['t', 'Time', [], 'Physics quantity'], ['λ', 'Wavelength', [], 'Physics quantity'], ['f', 'Frequency', [], 'Physics quantity'], ['p', 'Momentum', [], 'Physics quantity'],
  ['E', 'Energy', [], 'Physics quantity'], ['Q', 'Electric charge', [], 'Physics quantity'], ['I', 'Electric current', [], 'Physics quantity'],
  ['R', 'Resistance', [], 'Physics quantity'], ['V', 'Voltage', [], 'Physics quantity'], ['c', 'Speed of light', [], 'Physics quantity'],
  ['♂', 'Male', [], 'Symbol'], ['♀', 'Female', [], 'Symbol'], ['☉', 'Sun', [], 'Astronomy'], ['☽', 'Moon', [], 'Astronomy'], ['⊕', 'Earth', [], 'Astronomy'],
  ['♃', 'Jupiter', [], 'Astronomy'], ['♄', 'Saturn', [], 'Astronomy'], ['♆', 'Neptune', [], 'Astronomy'],
];

const GAMES: Row[] = [
  ['One person hides; everyone who finds them squeezes into the same hiding spot.', 'Sardines'],
  ['Ask permission to take steps toward the person at the finish line.', 'Mother May I?'],
  ['Copy the movements of the person at the front of the line.', 'Follow the leader'],
  ['Hold hands in a circle, sing, and fall down at the end.', 'Ring Around the Rosie'],
  ['Two players make an arch with their arms while others pass underneath and sing.', 'London Bridge'],
  ["Pass an object around quickly so you aren't holding it when the music stops.", 'Hot potato'],
  ['Pass a wrapped package while music plays; remove a layer when it stops.', 'Pass the parcel'],
  ['A blindfolded player tries to find and identify the others.', "Blind man's bluff"],
  ['A seeker guards a metal container that hidden players try to knock away.', 'Kick the can'],
  ['Search for and collect items from a list.', 'Scavenger hunt'],
  ['Follow clues leading to a hidden prize.', 'Treasure hunt'],
  ['Say you see something beginning with a letter; the others guess it.', 'I spy'],
  ['Identify a hidden object by asking up to twenty yes-or-no questions.', 'Twenty questions'],
  ['A clapping pattern with a partner while reciting a baking rhyme.', 'Pat-a-cake'],
  ['Use tweezers to remove pieces from a patient without setting off a buzzer.', 'Operation'],
  ['Follow a winding colorful path past sweet-themed places using color cards.', 'Candy Land'],
  ['Climb up ladders and slide down chutes on a numbered board.', 'Chutes and Ladders', ['Snakes and Ladders']],
  ['Buy properties, collect rent, and send other players to jail.', 'Monopoly'],
  ['Move four pawns from start to home and send opponents back using cards.', 'Sorry!'],
  ['Press a clear bubble to roll a die and move pieces around a track.', 'Trouble'],
  ['Spin a wheel through jobs, marriage, and retirement.', 'The Game of Life'],
  ['Find who did it, where it happened, and with which object.', 'Clue', ['Cluedo']],
  ['Jump diagonally over opposing pieces on a checkered board.', 'Checkers', ['Draughts']],
  ['Protect your king while moving rooks, bishops, knights, and pawns.', 'Chess'],
  ['Roll dice and move fifteen pieces around twenty-four triangular points.', 'Backgammon'],
  ['Match rectangular tiles by the number of dots at their ends.', 'Dominoes'],
  ['Match cards by color or number; say a special word when one card remains.', 'Uno'],
  ['Ask opponents for cards of a rank; draw from the pile if they have none.', 'Go Fish'],
  ['Match pairs and try not to be left holding the unmatched card.', 'Old Maid'],
  ['Match suit or rank; one particular rank is wild.', 'Crazy Eights'],
  ['Race to put your hand on a jack when it appears.', 'Slapjack'],
  ['Turn over two face-down cards at a time to collect matching pairs.', 'Memory', ['Concentration']],
  ['Place letter tiles on a crossword-style board and score points for words.', 'Scrabble'],
  ['Shake letter dice into a grid and find connected words.', 'Boggle'],
  ['Move small stones around a board with rows of shallow cups.', 'Mancala'],
  ['Mark numbers as a caller draws them until you complete a pattern.', 'Bingo'],
  ['Roll five dice to make scoring combinations, including five of a kind.', 'Yahtzee'],
  ['Move marbles across a star-shaped board to the opposite point.', 'Chinese checkers'],
  ['Build a chain-reaction contraption to catch the other players’ mice.', 'Mouse Trap'],
  ['Fit shapes into matching holes before a timer pops them out.', 'Perfection'],
  ['Repeat longer and longer sequences of flashing colored buttons.', 'Simon'],
  ['Roll balls up a ramp into rings worth different points.', 'Skee-ball'],
  ['Slide a puck across a table on a cushion of air.', 'Air hockey'],
  ['Spin rods holding little soccer players to kick a tiny ball.', 'Foosball', ['Table football']],
  ['Swing hand over hand across overhead bars on a playground.', 'Monkey bars'],
  ['Two children sit at opposite ends of a board balanced on a pivot.', 'Seesaw', ['Teeter-totter']],
  ['Fold a sheet into wings and see how far it glides.', 'Paper airplane'],
  ['Hop through numbered squares drawn in chalk.', 'Hopscotch'],
  ['One player is "it" and chases the others until they touch someone.', 'Tag'],
  ['Freeze when the caller turns around; move when their back is turned.', 'Red light, green light'],
];

const NAMES: Row[] = [
  ['The dark wizard whose name students are afraid to say.', 'Lord Voldemort'], ['The Dark Lord who forged the One Ring.', 'Sauron'],
  ['A white-robed wizard who betrays the fellowship in Middle-earth.', 'Saruman'], ['The blue-flamed ruler of the underworld in an animated Hercules film.', 'Hades'],
  ['A tiger who hunts Mowgli in The Jungle Book.', 'Shere Khan'], ['The pirate captain who seeks revenge against Peter Pan.', 'Captain Hook'],
  ['The grasshopper who bullies the ants in A Bug’s Life.', 'Hopper'], ['A former fan of Mr. Incredible turned villain.', 'Syndrome'],
  ['The royal adviser who turns an emperor into a llama.', 'Yzma'], ['The Shadow Man in The Princess and the Frog.', 'Dr. Facilier'],
  ['The Hun leader who invades China in Mulan.', 'Shan Yu'], ['The wealthy owner of Springfield’s nuclear power plant.', 'Mr. Burns'],
  ['A tiny restaurant owner who tries to steal a secret burger recipe.', 'Plankton'], ['The Koopa king who keeps kidnapping Princess Peach.', 'Bowser'],
  ['The mustached scientist who fights Sonic the Hedgehog.', 'Dr. Eggman'], ['Jessie and James belong to this Pokémon crime gang.', 'Team Rocket'],
  ['The wizard who hunts the Smurfs.', 'Gargamel'], ['The skull-faced enemy of He-Man.', 'Skeletor'],
  ['South Africa’s first Black president, imprisoned for 27 years before leading the country.', 'Nelson Mandela'],
  ['Grandson of Kim Il Sung and leader of North Korea.', 'Kim Jong Un'], ['Founder of North Korea and grandfather of Kim Jong Un.', 'Kim Il Sung'],
  ['Iraq’s president from 1979 until his overthrow in 2003.', 'Saddam Hussein'], ['Libyan ruler from 1969 until 2011.', 'Muammar Gaddafi'],
  ['Ugandan military ruler from 1971 to 1979.', 'Idi Amin'], ['Ethiopian emperor associated with the Rastafari movement.', 'Haile Selassie'],
  ['Zimbabwe’s longtime president who left office in 2017.', 'Robert Mugabe'], ['The first president of independent Kenya.', 'Jomo Kenyatta'],
  ['Jamaican Pan-African leader who founded the UNIA.', 'Marcus Garvey'],
  ['Indian independence leader known for nonviolent protest.', 'Mahatma Gandhi'], ['British prime minister through most of World War II.', 'Winston Churchill'],
  ['South American independence leader known as El Libertador.', 'Simón Bolívar'], ['British king during World War II and father of Elizabeth II.', 'George VI'],
  ['Last active ruler of the Ptolemaic Kingdom of Egypt.', 'Cleopatra'], ['Roman general assassinated on the Ides of March.', 'Julius Caesar'],
  ['First Roman emperor, previously known as Octavian.', 'Augustus'], ['Founder of the Mongol Empire.', 'Genghis Khan'],
];

/** Wrong answers near the right number, all positive and different from it. */
function nearNumbers(n: number, steps: number[]): string[] {
  const out: number[] = [];
  for (const d of steps) {
    const v = n + d;
    if (v > 0 && v !== n && !out.includes(v)) out.push(v);
  }
  return out.map(String);
}

function timesTables(): Card[] {
  const cards: Card[] = [];
  for (let a = 2; a <= 12; a++) {
    for (let b = 2; b <= 12; b++) {
      const n = a * b;
      const near = [...new Set([(a + 1) * b, (a - 1) * b, a * (b + 1), a * (b - 1), n + 10, n - 10, n + 2, n - 2])].filter((v) => v > 0 && v !== n);
      cards.push({ q: `${a} × ${b}`, a: String(n), alt: [], wrong: near.map(String) });
    }
  }
  return cards;
}

export function toRoman(n: number): string {
  const table: [number, string][] = [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];
  let out = '';
  for (const [v, s] of table) {
    while (n >= v) {
      out += s;
      n -= v;
    }
  }
  return out;
}

function romanNumerals(): Card[] {
  const cards: Card[] = [];
  const steps = [1, -1, 10, -10, 5, -5, 4, -4, 9, -9];
  for (let n = 1; n <= 100; n++) {
    cards.push({ q: toRoman(n), a: String(n), alt: [], hint: 'Roman to number', wrong: nearNumbers(n, steps) });
    cards.push({ q: String(n), a: toRoman(n), alt: [], hint: 'Number to Roman', wrong: nearNumbers(n, steps).map((v) => toRoman(Number(v))) });
  }
  for (const year of [1492, 1776, 1865, 1914, 1945, 1969, 1999, 2000, 2010, 2024]) {
    cards.push({ q: toRoman(year), a: String(year), alt: [], hint: 'Roman to number', wrong: nearNumbers(year, [1, -1, 10, -10, 100, -100, 50, -50]) });
  }
  return cards;
}

/**
 * Picture cards kept out of play as not suitable for every age. A card's picture is found by its
 * place in the list, so these stay in the generated list and are skipped here.
 */
export const PICTURE_SKIP = new Set(['Rum cake', 'Candy cigarettes', 'Playboi Carti']);

function pictures(id: keyof typeof PICTURE_PACKS): Pack {
  const [label, ask, list] = PICTURE_PACKS[id];
  const cards = list.map(([a, hint], n) => ({ q: '', a, alt: [], hint, img: `/pics/${id}/${n}.webp` }));
  return { id, label, ask, cards: cards.filter((c) => !PICTURE_SKIP.has(c.a)) };
}

function riddleCards(): Card[] {
  return RIDDLES.map((r) => ({
    q: r.lines.join(' '),
    a: r.a,
    alt: r.alt,
    hint: r.cat,
  }));
}

function teaserCards(): Card[] {
  return THINK_TWICE_BANK.filter((p) => !p.visual && p.instructions && p.answer).map((p) => ({
    q: p.instructions,
    a: String(p.answer),
    alt: p.aliases ?? [],
    hint: p.category,
  }));
}

export const PACKS: Record<PackId, Pack> = {
  ...(Object.fromEntries(PICTURE_IDS.map((id) => [id, pictures(id)])) as Record<keyof typeof PICTURE_PACKS, Pack>),
  phrase: { id: 'phrase', label: 'Finish the Phrase', ask: 'Finish the saying', cards: rows(PHRASE) },
  acronyms: { id: 'acronyms', label: 'Acronyms', ask: 'What does it stand for?', cards: rows(ACRONYMS) },
  symbols: { id: 'symbols', label: 'Symbols & Units', ask: 'What does this symbol mean?', cards: rows(SYMBOLS) },
  times: { id: 'times', label: 'Times Tables', ask: 'Quick, what is', cards: timesTables() },
  roman: { id: 'roman', label: 'Roman Numerals', ask: 'Convert it', cards: romanNumerals() },
  games: { id: 'games', label: 'Playground & Board Games', ask: 'Name the game', cards: rows(GAMES) },
  names: { id: 'names', label: 'Famous Names', ask: 'Who is it?', cards: rows(NAMES) },
  riddles: { id: 'riddles', label: 'Riddles', ask: 'Solve the riddle', cards: riddleCards() },
  teasers: { id: 'teasers', label: 'Brain Teasers', ask: 'Think twice', cards: teaserCards() },
};
