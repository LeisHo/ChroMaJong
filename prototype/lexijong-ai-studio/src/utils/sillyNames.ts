/**
 * Silly name generator for the default player name ("Donny McDonaldson", "Jimothy Timothy").
 * Names are written with "|" between syllables so the modifiers know where the first syllable ends.
 * A modifier is a small rule that turns a real name into a silly one; names it doesn't fit return null.
 */
export interface NameEntry {
  full: string;
  parts: string[];
}
import { ADDED_NAMES, NAME_EDITS } from './nameEdits.ts';

const entry = (s: string): NameEntry => ({ full: s.replace(/\|/g, ''), parts: s.split('|') });

export const MALE_NAMES = [
  'Bob', 'Jim', 'Tim', 'Tom', 'Dan', 'Don', 'Ron', 'Ted', 'Fred', 'Greg', 'Doug', 'Chad', 'Brad', 'Rob', 'Bill', 'Will', 'Phil', 'Sam', 'Max',
  'Hank', 'Carl', 'Walt', 'Stan', 'Ken', 'Mike', 'Pete', 'Rick', 'Seth', 'Jack', 'Mark', 'Matt', 'Nick', 'Paul', 'Scott', 'Todd', 'Dave', 'Dean',
  'Neil', 'Kirk', 'Kyle', 'Wade', 'Brent', 'Blake', 'Chuck', 'Craig', 'Grant', 'Jeff', 'Josh', 'Kurt', 'Lance', 'Luke', 'Mitch', 'Rod', 'Ross',
  'Zack', 'Jake', 'Gene', 'Bruce', 'Cole', 'Vince', 'Wes', 'John', 'James', 'Charles', 'Frank', 'Ralph', 'Steve', 'Glenn', 'Lloyd', 'Shawn', 'Sean',
  'Wayne', 'Keith', 'Jess', 'Russ', 'Cory', 'Tim|o|thy', 'Don|ald', 'Rob|ert', 'Wil|liam', 'Jon|a|than', 'Rich|ard', 'Chris|to|pher', 'Ben|ja|min',
  'Al|bert', 'Mi|chael', 'Ste|ven', 'Ken|neth', 'An|drew', 'Nich|o|las', 'Ger|ald', 'Ray|mond', 'Der|ek', 'Ed|ward', 'Wal|ter', 'Gor|don', 'Ar|thur',
  'Lar|ry', 'Ter|ry', 'Ger|ry', 'Bar|ry', 'Har|ry', 'Pat|rick', 'Law|rence', 'Nor|man', 'Ron|ald', 'Vin|cent', 'Zach|a|ry', 'Aa|ron', 'Al|an',
  'Al|fred', 'Ant|o|ny', 'Ben|ny', 'Cal|vin', 'Cam|er|on', 'Dan|iel', 'Dav|id', 'Den|nis', 'Dun|can', 'Eu|gene', 'Fred|er|ick', 'Geof|frey',
  'Gra|ham', 'Gre|go|ry', 'Ho|ward', 'Ja|cob', 'Ja|son', 'Jer|e|my', 'Jo|seph', 'Jus|tin', 'Ke|vin', 'Leon|ard', 'Lew|is', 'Mar|tin', 'Mat|thew',
  'Ste|phen', 'Ty|ler', 'Bran|don', 'Eth|an', 'Lo|gan', 'Dy|lan', 'Tra|vis', 'Ev|an', 'Ad|am', 'A|lex', 'Aus|tin', 'Bry|an', 'Cur|tis', 'Dar|ren',
  'Der|rick', 'Doug|las', 'Dus|tin', 'Er|ic', 'Jar|ed', 'Jes|se', 'Jor|dan', 'Ju|li|an', 'Mar|cus', 'Mel|vin', 'Na|than', 'Nel|son', 'Pe|ter',
  'Rod|ney', 'Ro|ger', 'Rus|sell', 'Vic|tor', 'War|ren', 'Lu|cas', 'Hun|ter', 'Ma|son', 'Jo|el', 'Ri|ley', 'Mar|shall', 'Os|car', 'Quen|tin',
  'Ev|er|ett', 'Cor|ey', 'Mor|gan', 'Ja|vi|er', 'Xa|vi|er', 'Hen|ry', 'Ker|ry', 'Ad|rian', 'Cal|eb', 'Co|dy', 'Col|in', 'Con|nor', 'Da|mon',
  'Mar|vin', 'Ol|i|ver', 'To|ny', 'An|dy', 'Ber|nard', 'Chris', 'Si|mon', 'Thom|as', 'E|li|jah', 'I|saac', 'Ro|land', 'Ar|nold',
].map(entry).concat(ADDED_NAMES.male.map(entry));


export const FEMALE_NAMES = [
  'Ann', 'Meg', 'Kim', 'Liz', 'Pam', 'Deb', 'Jan', 'Pat', 'Jill', 'Kate', 'Jane', 'Jess', 'Beth', 'Rose', 'Peg', 'Nan', 'Tess', 'Dawn', 'Faith',
  'Gwen', 'Hope', 'June', 'Lynn', 'Ruth', 'Jean', 'Joan', 'Claire', 'Blair', 'Paige', 'Grace', 'Jade', 'Kris', 'Trish', 'Jen', 'Fern', 'Bess',
  'Nell', 'Brooke', 'Pearl', 'Eliz|a|beth', 'Jen|ni|fer', 'Sa|man|tha', 'Mar|ga|ret', 'Cath|er|ine', 'Vic|to|ri|a', 'Ste|pha|nie', 'Bar|ba|ra',
  'Pa|tri|cia', 'Deb|o|rah', 'Nat|a|lie', 'Re|bec|ca', 'Mi|chelle', 'Jac|que|line', 'Chris|tine', 'Ka|ren', 'Sa|rah', 'Han|nah', 'Ju|li|a', 'Lau|ra',
  'Al|ice', 'Em|i|ly', 'Ol|i|via', 'Mel|is|sa', 'A|man|da', 'An|drea', 'An|ge|la', 'Ash|ley', 'Ni|cole', 'Ra|chel', 'Ka|tie', 'A|me|lia',
  'Ab|i|gail', 'Em|ma', 'So|phi|a', 'Is|a|bel|la', 'Mad|i|son', 'Ma|ri|a', 'Mon|i|ca', 'Lin|da', 'Su|san', 'Bet|ty', 'Dor|o|thy', 'San|dra',
  'Don|na', 'Car|ol', 'Shar|on', 'Kim|ber|ly', 'Lau|ren', 'Dan|i|elle', 'Bri|an|na', 'Hail|ey', 'Jes|si|ca', 'Brit|ta|ny', 'Tif|fa|ny', 'Heath|er',
  'Am|ber', 'Meg|an', 'Kel|ly', 'Er|in', 'Ja|net', 'Joy|ce', 'Ju|dy', 'Ka|thy', 'Li|sa', 'Lo|ri', 'Mar|tha', 'Nan|cy', 'Pol|ly', 'Sal|ly',
  'Shir|ley', 'Te|re|sa', 'Di|ane', 'Chris|ti|na', 'Cin|dy', 'Con|nie', 'Den|ise', 'Glo|ri|a', 'Pe|nel|o|pe', 'Va|ler|ie', 'Vi|o|let', 'Wen|dy',
  'Bev|er|ly', 'Car|rie', 'Hel|en', 'Ju|lie', 'Dai|sy', 'Lu|cy', 'Rob|in', 'Bon|nie', 'Mar|i|lyn', 'Ir|ene', 'Ju|dith', 'Kath|leen', 'Lil|ian',
  'Car|o|line', 'Char|lotte', 'Con|stance', 'Cyn|thi|a', 'Es|ther', 'Flor|ence', 'Fran|ces', 'Gen|e|vieve', 'Geor|gi|a', 'Ro|ber|ta', 'Rox|anne',
  'Sab|ri|na', 'Sheil|a', 'Syl|vi|a', 'Va|nes|sa', 'Yvonne', 'Hen|ri|et|ta', 'Cam|i|lla', 'Al|ex|an|dra', 'Ar|i|el', 'Au|drey', 'Beat|rice',
  'Tra|cy', 'Ja|mie', 'Hol|ly', 'Lau|rie', 'Bren|da', 'Deb|bie', 'Su|zan|ne', 'Ka|ri|na', 'Ja|nice', 'Al|li|son', 'Ev|e|lyn', 'Ga|brielle',
  'Ar|i|an|na', 'Ma|ya', 'Syd|ney', 'Le|ah', 'Ni|na', 'Re|gi|na', 'Lo|is', 'Lou|ise', 'Ta|ma|ra', 'Lind|sey', 'Court|ney', 'Ca|ro|lyn', 'Kris|ten',
  'Ros|a|lie', 'Jo|an|na', 'Ja|ne|tte', 'Mar|ga|ri|ta', 'Pat|sy', 'Ter|ri', 'Dar|lene', 'Ron|da', 'Tam|my', 'Wan|da', 'Mar|cia', 'Ma|rie', 'Stel|la',
  'Viv|i|an', 'Ka|tri|na', 'Ab|by', 'Ma|ri|sa', 'Na|o|mi', 'Cas|sie',
].map(entry).concat(ADDED_NAMES.female.map(entry));


/** "Bob" + vowel suffix -> "Bobb": the last consonant is doubled after a single vowel (not after "ll", "ss", ...). */
const grow = (stem: string, suffix: string): string => {
  if (/e$/i.test(stem) && /[aeiouy]/i.test(suffix[0])) return stem.slice(0, -1) + suffix; // Sue + erino = Suerino
  const m = /^[^aeiou]+[aeiou]([^aeiouwxyv])$/i.exec(stem);
  if (m && /[aeiouy]/i.test(suffix[0]) && stem[stem.length - 2].toLowerCase() !== m[1].toLowerCase()) return stem + m[1] + suffix;
  return stem + suffix;
};
/** The first syllable (the first two when the first is a bare 1-2 letters, like the "A" in Amanda). */
const stemOf = (n: NameEntry) => (n.parts[0].length < 3 && n.parts.length > 1 ? n.parts[0] + n.parts[1] : n.parts[0]);
const single = (n: NameEntry) => n.parts.length === 1;
const endsY = (s: string) => /(y|ie|ey)$/i.test(s);
const cap = (s: string) => s.replace(/(.)\1{2,}/gi, '$1$1').replace(/(^|[ '-])([a-z])/g, (_, a, b) => a + b.toUpperCase());

export type NameRole = 'first' | 'surname' | 'both';
export interface NameModifier {
  id: string;
  label: string;
  role: NameRole;
  /** One line: how the rule works. */
  rule: string;
  /** Silly form of the name, or null when the rule doesn't fit that name. */
  apply: (n: NameEntry) => string | null;
}

/** First consonant of the second syllable when it is a single one before a vowel (Al|fred -> f, Ben|ja|min -> j), else ''. */
const onsetOf = (n: NameEntry): string => (n.parts.length > 1 ? (/^[bdfgjklmnprstvz](?=[aeiouylr])/i.exec(n.parts[1])?.[0] ?? '') : '');
/** -y after the first syllable: Donny, Timmy, Alfy (a short first syllable borrows the next consonant), Eddy. Null when the first syllable ends in a vowel sound. */
/** Names whose -y form is spelled -ie or otherwise by hand (John -> Johnnie); null means no -y form. Everything else follows the rule. */
const NICK_Y: Record<string, string | null> = {"John": "Johnnie", "Jack": "Jackie", "Mike": "Mikey", "Pete": "Petey", "Jake": null, "Luke": null, "Kyle": null, "Blake": "Blakey", "Wade": "Wadey", "Gene": null, "Cole": null, "Bruce": null, "Vince": "Vinnie", "Steve": "Stevie", "Wayne": "Waynie", "Jess": null, "Jessica": "Jessie", "Jesse": "Jessie", "Sean": "Seanie", "Dean": null, "Shawn": "Shawnie", "Neil": null, "Frank": "Frankie", "Hank": "Hankie", "Chuck": "Chuckie", "Zack": "Zackie", "Walt": "Wally", "Walter": "Wally", "Max": null, "Doug": "Dougie", "Greg": "Greggie", "Craig": null, "Josh": "Joshie", "Kurt": null, "Ralph": "Ralphie", "Lloyd": null, "Keith": null, "Seth": "Sethie", "Mitch": null, "Ross": null, "James": null, "Charles": null, "Richard": "Richie", "Lawrence": "Larry", "Arthur": "Artie", "Martin": "Marty", "Marcus": "Marky", "Austin": "Austy", "Geoffrey": "Geoffy", "Leonard": "Lenny", "Lewis": "Lewie", "Evan": "Evie", "Ethan": "Ethie", "Brandon": "Brandy", "Curtis": "Curtie", "Douglas": "Dougie", "Dustin": "Dusty", "Eric": null, "Jordan": "Jordie", "Melvin": "Melvie", "Russell": "Rusty", "Victor": "Vicky", "Hunter": "Hunty", "Marshall": "Marshie", "Oscar": "Ossie", "Everett": "Evvie", "Quentin": "Quentie", "Corey": "Corie", "Morgan": "Morgie", "Adrian": "Adie", "Colin": "Collie", "Connor": "Connie", "Marvin": "Marvie", "Oliver": "Ollie", "Bernard": "Bernie", "Thomas": "Tommy", "Arnold": "Arnie", "Gordon": "Gordie", "Norman": "Normie", "Zachary": "Zackie", "Nicholas": "Nicky", "Calvin": "Calvie", "Justin": "Justie", "Albert": "Albie", "Edward": "Eddie", "Frederick": "Freddie", "Chris": "Chrissie", "Ann": "Annie", "Meg": "Meggie", "Kim": "Kimmie", "Liz": "Lizzie", "Pam": "Pammie", "Deb": "Debbie", "Jan": "Janie", "Jill": "Jillie", "Kate": "Katie", "Jane": "Janie", "Beth": "Bethie", "Rose": "Rosie", "Nan": "Nannie", "Tess": "Tessie", "Dawn": "Dawnie", "Faith": "Faithie", "Gwen": "Gwennie", "Hope": "Hopie", "June": "Junie", "Lynn": "Lynnie", "Ruth": "Ruthie", "Jean": "Jeannie", "Joan": "Joanie", "Claire": "Clairie", "Blair": "Blairie", "Paige": "Paigie", "Grace": "Gracie", "Jade": "Jadie", "Kris": "Krissie", "Trish": "Trishie", "Jen": "Jennie", "Fern": "Fernie", "Bess": "Bessie", "Nell": "Nellie", "Brooke": "Brookie", "Pearl": "Pearlie", "Elizabeth": "Ellie", "Jennifer": "Jennie", "Margaret": "Maggie", "Catherine": "Cathie", "Victoria": "Vickie", "Barbara": "Barbie", "Natalie": "Nattie", "Christine": "Chrissie", "Hannah": "Hannie", "Alice": "Allie", "Emily": "Emmie", "Olivia": "Ollie", "Melissa": "Mellie", "Andrea": "Andie", "Angela": "Angie", "Ashley": "Ashie", "Abigail": "Abbie", "Emma": "Emmie", "Isabella": "Izzie", "Madison": "Maddie", "Monica": "Monnie", "Linda": "Lindie", "Dorothy": "Dottie", "Sandra": "Sandie", "Donna": "Donnie", "Carol": "Carrie", "Sharon": "Sharrie", "Kimberly": "Kimmie", "Danielle": "Dannie", "Brittany": "Brittie", "Tiffany": "Tiffie", "Heather": "Heathie", "Amber": "Ambie", "Megan": "Meggie", "Erin": null, "Martha": "Martie", "Nancy": "Nannie", "Shirley": "Shirlie", "Christina": "Chrissie", "Cindy": "Cinnie", "Denise": "Dennie", "Wendy": "Wennie", "Beverly": "Bevvie", "Robin": "Robbie", "Helen": "Hellie", "Bonnie": null, "Marilyn": "Marrie", "Irene": null, "Lilian": "Lillie", "Caroline": "Carrie", "Charlotte": "Charlie", "Constance": "Connie", "Cynthia": "Cynnie", "Esther": "Essie", "Florence": "Florrie", "Frances": "Frannie", "Genevieve": "Gennie", "Georgia": "Georgie", "Roxanne": "Roxie", "Sabrina": "Sabbie", "Sheila": "Sheilie", "Sylvia": "Sylvie", "Yvonne": "Yvonnie", "Henrietta": "Hettie", "Camilla": "Cammie", "Alexandra": "Alexie", "Ariel": "Arie", "Beatrice": "Beattie", "Brenda": "Brennie", "Debbie": null, "Allison": "Allie", "Evelyn": "Evie", "Arianna": "Arie", "Sydney": "Sydie", "Lindsey": "Lindie", "Courtney": "Courtie", "Kristen": "Krissie", "Rosalie": "Rosie", "Margarita": "Margie", "Patsy": "Pattie", "Terri": null, "Darlene": "Darlie", "Ronda": "Ronnie", "Wanda": "Wandie", "Marcia": "Marcie", "Stella": "Stellie", "Vivian": "Vivie", "Cassie": null, "Brent": null, "Brad": null, "Carl": null, "Grant": null, "Kirk": null, "Lance": null, "Dave": "Davey", "David": "Davey"};
const nickY = (n: NameEntry): string | null => {
  if (n.full in NICK_Y) return NICK_Y[n.full];
  const p0 = n.parts[0];
  let out: string;
  if (single(n)) out = endsY(n.full) ? '' : grow(p0, 'y');
  else if (/[aeiouy]$/i.test(p0)) return null;
  else if (p0.length >= 3) out = grow(p0, 'y');
  else {
    const on = onsetOf(n);
    out = on ? p0 + on + 'y' : /^[aeiou][^aeiouwxyv]$/i.test(p0) ? p0 + p0[1] + 'y' : p0 + 'y';
  }
  return !out || out.toLowerCase() === n.full.toLowerCase() ? null : out;
};
/** -o after the first syllable for names of any length (Bobbo, Benjo for Benjamin); null when the first syllable ends in a vowel sound. */
const nickO = (n: NameEntry): string | null => {
  if (single(n)) return grow(n.full, 'o');
  if (/[aeiouy]$/i.test(n.parts[0])) return null;
  return grow(n.parts[0] + onsetOf(n), 'o');
};

/** The last vowel of a first syllable, ignoring a silent final e ("Jim" -> i, "Jane" -> a). */
const lastVowel = (stem: string): string => {
  const w = /[^aeiou]e$/i.test(stem) && /[aeiouy]/i.test(stem.slice(0, -2)) ? stem.slice(0, -1) : stem;
  return /([aeiou])[^aeiou]*$/i.exec(w)?.[1].toLowerCase() ?? '';
};
const vowelSon = (n: NameEntry): string | null => {
  const stem = stemOf(n);
  const v = lastVowel(stem);
  return v ? grow(stem, v + 'son') : null;
};

const suffixOnStem = (suffix: string) => (n: NameEntry) => grow(stemOf(n), suffix);

const BASE_MODIFIERS: NameModifier[] = [
  { id: 'y', label: '-y after the first syllable', role: 'first', rule: 'Adds -y to the first syllable and drops the rest (Donald → Donny, Timothy → Timmy, Alfred → Alfy); the last consonant doubles after one short vowel. Skipped when the first syllable ends in a vowel sound or the result is the name itself (Benny).', apply: nickY },
  { id: 'y-whole', label: '-ie on the whole name (rare)', role: 'first', rule: 'Rare. Names of more than one syllable that end in a consonant get -ie after the doubled last letter (Matthew → Matthewwie, Oscar → Oscarrie).', apply: (n) => (single(n) || /[aeiouy]$/i.test(n.full) ? null : n.full + n.full.slice(-1) + 'ie') },
  { id: 'o', label: '-o after the first syllable', role: 'first', rule: 'Adds -o to the first syllable (Bob → Bobbo, Benjamin → Benjo). Skipped when the first syllable ends in a vowel sound.', apply: nickO },
  { id: 'o-whole', label: '-o on the whole name', role: 'first', rule: 'Adds -o to the end of the whole name when it has more than one syllable and ends in a consonant (Donald → Donaldo, Benjamin → Benjamino). Skipped for names ending in a vowel sound.', apply: (n) => (single(n) || /[aeiouy]$/i.test(n.full) ? null : n.full + 'o') },
  { id: 's', label: '-s after the first syllable', role: 'both', rule: 'One-syllable names only: adds -s (Bob → Bobs).', apply: (n) => (single(n) && !/s$/i.test(n.full) ? n.full + 's' : null) },
  { id: 'ster', label: '-ster', role: 'first', rule: 'Adds -ster to the first syllable; a first syllable already ending in s keeps just one s there (Tess → Tesster).', apply: (n) => { const stem = stemOf(n); return /s$/i.test(stem) ? stem + 'ter' : grow(stem, 'ster'); } },
  { id: 'erino', label: '-erino', role: 'first', rule: 'Adds -erino to the first syllable.', apply: suffixOnStem('erino') },
  { id: 'ino', label: '-ino', role: 'first', rule: 'Adds -ino to the first syllable (Bob → Bobbino, Jen → Jennino, Tom → Tommino).', apply: suffixOnStem('ino') },
  { id: 'ius', label: '-ius', role: 'first', rule: 'Adds -ius to the first syllable, like a Roman emperor. A first syllable ending in y or i loses it first (Ty → Tius).', apply: (n) => { const stem = stemOf(n); return /(ie|ey)$/i.test(stem) ? stem.slice(0, -2) + 'ius' : /[yi]$/i.test(stem) ? stem.slice(0, -1) + 'ius' : grow(stem, 'ius'); } },
  { id: 'son', label: '-son', role: 'surname', rule: 'Adds -son to the whole name (Donald → Donaldson). Names ending in s are skipped.', apply: (n) => (/s$/i.test(n.full) ? null : n.full + 'son') },
  { id: 'vson', label: '-_son (last vowel + son)', role: 'surname', rule: 'Like -son, but the last vowel of the first syllable comes back before it (Jim → Jimmison, Tom → Tommoson).', apply: vowelSon },
  { id: 'ington', label: '-ington', role: 'surname', rule: 'Adds -ington to the first syllable (the last consonant doubles after one short vowel).', apply: suffixOnStem('ington') },
  { id: 'ton', label: '-ton', role: 'surname', rule: 'Rare. Adds -ton to the first syllable (Bob → Bobton). Can sit on top of a first-name modifier (Timothy → Timmoton).', apply: suffixOnStem('ton') },
  { id: 'erton', label: '-erton', role: 'surname', rule: 'Adds -erton to the first syllable.', apply: suffixOnStem('erton') },
  { id: 'stein', label: '-stein', role: 'surname', rule: 'Adds -stein to the first syllable.', apply: suffixOnStem('stein') },
  { id: 'ski', label: '-ski', role: 'surname', rule: 'Adds -ski to the first syllable.', apply: suffixOnStem('ski') },
  { id: 'worth', label: '-sworth', role: 'surname', rule: 'Adds -sworth to the first syllable (Bob → Bobsworth); when the name already ends in an s sound (s, x, z, ce, se) it is just -worth (Chris → Chrisworth).', apply: (n) => { const stem = stemOf(n); return stem + (/(s|x|z|ce|se|ze)$/i.test(stem) ? 'worth' : 'sworth'); } },
  { id: 'man', label: '-man', role: 'surname', rule: 'Adds -man to the first syllable.', apply: suffixOnStem('man') },
  { id: 'ford', label: '-ford', role: 'surname', rule: 'Adds -ford to the first syllable.', apply: suffixOnStem('ford') },
  { id: 'mc', label: 'Mc- prefix', role: 'surname', rule: 'Puts Mc in front. Stackable: it also goes on top of -son, -s, -ington, -erton, -stein and the plain name (McBob, McBobson, McBobs).', apply: (n) => 'Mc' + n.full },
];

/** Every modifier follows Leis's per-name edits first (NAME_EDITS), then its own rule. A result equal to the name itself counts as "not applied". */
export const MODIFIERS: NameModifier[] = BASE_MODIFIERS.map((m) => ({
  ...m,
  apply: (n: NameEntry) => {
    const k = `${n.full}:${m.id}`;
    const v = k in NAME_EDITS ? NAME_EDITS[k].trim() || null : m.apply(n);
    return v && v.toLowerCase() !== n.full.toLowerCase() ? v : null;
  },
}));


/** Bill + William = Billiam: the first syllable of A, then B without its first syllable (a shared letter is written once). */
const mix = (a: NameEntry, b: NameEntry): string => {
  const stem = stemOf(a);
  const rest = b.parts.slice(1).join('');
  return stem[stem.length - 1].toLowerCase() === rest[0].toLowerCase() ? stem + rest.slice(1) : stem + rest;
};
/**
 * Only blends that read like a real silly name are used, so every pair is picked by hand. A free-for-all mix gives things like "Jondinand".
 * Each pair is [short name, long name]: Jim + Timothy = Jimothy.
 */
export const BLEND_PAIRS: { male: boolean; a: string; b: string }[] = [
  ['Jim', 'Timothy'], ['Tom', 'Timothy'], ['Bill', 'William'], ['Bob', 'Robert'], ['Dan', 'Jonathan'], ['Ron', 'Jonathan'], ['Nick', 'Nicholas'],
  ['Ted', 'Edward'], ['Rick', 'Richard'],
].map(([a, b]) => ({ male: true, a, b })).concat(
  [['Liz', 'Elizabeth'], ['Ann', 'Elizabeth'], ['Kate', 'Catherine'], ['Bess', 'Elizabeth'], ['Pam', 'Samantha'], ['Kim', 'Samantha'], ['Jill', 'Julia']].map(([a, b]) => ({ male: false, a, b }))
);
/** The blended name of a hand-picked pair whose two names are both in the index, or null. */
export const blendOf = (pair: { male: boolean; a: string; b: string }): string | null => {
  const pool = pair.male ? MALE_NAMES : FEMALE_NAMES;
  const a = pool.find((n) => n.full === pair.a);
  const b = pool.find((n) => n.full === pair.b);
  return a && b && b.parts.length > 1 ? mix(a, b) : null;
};


/** Real names and look-alikes a blend must not collide with (from Leis's blend page rules). */
const REAL_NAMES = new Set('Deric Thomson Kristine Kristin Christen Mary Marianna Mariel Corgan Maria Marie Marian Mariah Marina Marlene Marla Marty Marcia Marcella Marcy Barb Barbie Bart Sherry Shari Sharona Darla Darlin Daron Carey Kerri Terrie Peterson Peterman Valery Valeria Valerian Connie Connor Bonnie Ellie Ally Allie Annie Anna Anne Lucy Lucille Lila Lily Lola Lori Lara Larissa Larry Laurie Leah Leia Lena Lenny Leon Leona Leroy Leslie Lester Levi Lewis Liam Lincoln Lindsay Lionel Lloyd Lonnie Lorenzo Louis Luca Lucas Luther Lyle Lynn Mabel Mack Maddox Madeline Maggie Malcolm Mandy Manuel Marc Marco Margo Marion Mario Marlon Marsha Martina Marvin Maude Maurice Max Maxine May Maya Maylene Megan Mel Melanie Melody Melvin Mercedes Meredith Mia Michaela Mickey Miguel Mildred Miles Milo Mindy Miranda Miriam Misty Mitchell Molly Mona Monty Moses Muriel Myra Myron Nadia Nancy Naomi Nash Neal Ned Nellie Nelson Nigel Nina Noah Noel Nora Norma Norris Olga Olive Omar Opal Orson Otis Owen Pablo Paige Pamela Pandora Parker Pat Patricia Paulette Pearl Pedro Penny Percy Perry Petra Phoebe Phyllis Pierce Polly Porter Preston Priscilla Quinn Rachael Ralph Ramona Randall Randy Raphael Raquel Ray Rebekah Reed Reggie Rene Renee Rex Rhonda Rita Roberta Rocky Rod Rodney Roland Rory Rosa Rosemary Ross Rowan Roy Ruby Rudy Rufus Russ Ryan Sabrina Sadie Sally Sandy Santiago Sasha Saul Sawyer Scarlett Shane Sheldon Shelly Sherman Sidney Silas Skylar Sonia Spencer Stacy Stuart Sue Sullivan Summer Susie Sven Tabitha Tanya Tara Tate Taylor Teresa Theo Theodore Tina Toby Tracy Trent Trevor Trina Tristan Troy Trudy Tucker Tyler Tyrone Ulysses Uma Vance Vera Vernon Veronica Vicki Violet Virgil Wallace Walt Wanda Warner Wesley Whitney Wilbur Wilma Winston Wyatt Xander Yolanda Zane Zelda Zoe'.toLowerCase().split(' '));
const lev = (x: string, y: string): number => {
  x = x.toLowerCase(); y = y.toLowerCase();
  const d: number[][] = [];
  for (let i = 0; i <= x.length; i++) d[i] = [i];
  for (let j = 1; j <= y.length; j++) d[0][j] = j;
  for (let i = 1; i <= x.length; i++) for (let j = 1; j <= y.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1));
  return d[x.length][y.length];
};
let reservedCache: { names: string[]; set: Set<string> } | null = null;
const reserved = () => {
  if (reservedCache) return reservedCache;
  const names = [...MALE_NAMES, ...FEMALE_NAMES].map((n) => n.full);
  const set = new Set<string>(REAL_NAMES);
  for (const n of [...MALE_NAMES, ...FEMALE_NAMES]) {
    set.add(n.full.toLowerCase());
    for (const m of MODIFIERS) { const v = m.apply(n); if (v) v.split(',').forEach((x) => set.add(x.trim().toLowerCase())); }
  }
  return (reservedCache = { names, set });
};
/** Whether a stacked blend equals a real name or an index name + modifier, or is one letter off an index name. */
const stackTaken = (w: string): boolean => {
  const r = reserved(), low = w.toLowerCase();
  return r.set.has(low) || r.names.some((n) => lev(n, w) <= 1);
};
const blendOk = (out: string, a: NameEntry, b: NameEntry, overlap: boolean): boolean => {
  const low = out.toLowerCase(), la = a.full.toLowerCase(), lb = b.full.toLowerCase();
  if (!out || low === la || low === lb) return false;
  // A vowel pair that neither name has changes how the syllables sound (Isa + ilyn = Isailyn).
  for (const dm of low.match(/ai|ei|oi|au|eu|ou|oa|ee|ie|ea|ey|ay|oy|uy/g) ?? []) if (!(la + ' ' + lb).includes(dm)) return false;
  const r = reserved();
  if (r.set.has(low)) return false;
  if (!overlap && a.parts.length > 1 && low.includes(la)) return false;
  if (!overlap && low.includes(lb)) return false;
  if (!overlap && a.parts.length > 1 && low.indexOf(la.replace(/[aeiouy]+$/, '')) === 0) return false;
  if (!overlap) for (const n of r.names) if (n !== a.full && n !== b.full && lev(n, out) <= 1) return false;
  return true;
};
const doubledJoin = (x: NameEntry) => x.parts.length > 1 && x.parts[0].slice(-1).toLowerCase() === x.parts[1].charAt(0).toLowerCase();
/** Blend of two index names by Leis's rules (classic join, overlap, extended stem), or '' when the pair doesn't blend. */
let cpairs: Set<string> | null = null;
/** Whether two consonants meet inside some real name (so a join making them meet sounds natural). */
const cpair = (p: string): boolean => {
  if (!cpairs) {
    cpairs = new Set();
    for (const n of [...reserved().names, ...REAL_NAMES]) {
      const l = n.toLowerCase();
      for (let i = 0; i + 1 < l.length; i++) if (!/[aeiouy]/.test(l[i]) && !/[aeiouy]/.test(l[i + 1])) cpairs.add(l.slice(i, i + 2));
    }
  }
  return cpairs.has(p.toLowerCase());
};
const WORD_NAMES = ['Fat', 'Boob', 'Nip', 'Dick', 'Tit', 'Butt', 'Scrot', 'Scrots', 'Scrote', 'Tubs', 'Poop', 'Poo', 'Pee', 'Titty', 'Balls', 'Hump'];
export const autoBlend = (a: NameEntry, b: NameEntry): string => {
  if (b.parts.length < 2 || a.full === b.full || lev(a.full, b.full) <= 2) return '';
  let stem = stemOf(a), rest = b.parts.slice(1).join('');
  const used0 = a.parts[0].length < 3 && a.parts.length > 1 ? 2 : 1;
  if (/i$/i.test(stem) && a.parts[used0] && /^a/i.test(a.parts[used0])) stem += 'a'; // Ari + a + rren (Arianna)
  if (/[aeiouy]$/i.test(stem)) { // after a vowel the r of the second name is doubled (Ari + rren)
    if (doubledJoin(b) && /^r/i.test(b.parts[1])) rest = b.parts[0].slice(-1) + rest;
    else if (/^r[aeiouy]/i.test(rest)) rest = 'r' + rest;
  }
  const c: { t: string; ov: boolean }[] = [];
  const same = stem.slice(-1).toLowerCase() === rest.charAt(0).toLowerCase();
  const sameC = same && /[^aeiouy]/i.test(stem.slice(-1)); // a shared consonant joins smoothly; a shared vowel does not
  const classic = { t: same && !doubledJoin(a) && !doubledJoin(b) ? stem + rest.slice(1) : stem + rest, ov: false };
  if (b.parts[0].length > 1) {
    const lb0 = b.parts[0].toLowerCase();
    let at = a.full.toLowerCase().indexOf(lb0, 1);
    while (at > 0) { c.push({ t: a.full.slice(0, at) + b.full, ov: true }); at = a.full.toLowerCase().indexOf(lb0, at + 1); }
  }
  // A classic join that just re-attaches a whole first name ending in a vowel (Coryfeo) loses to an overlap (Corfeo).
  if (/[aeiouy]$/i.test(a.full) && classic.t.toLowerCase().includes(a.full.toLowerCase())) c.push(classic); else c.unshift(classic);
  const on = a.parts[used0] && /^[^aeiouy]/i.test(a.parts[used0]) ? a.parts[used0].charAt(0) : '';
  if (on) c.push({ t: stem + on + rest, ov: false });
  // Two consonants that never meet inside a real name (Pat + leb, Vanes + gela): reach further into A and drop the onset of B's tail (Patreb, Vanessela).
  if (on && /[bcdfgkpstvxz]$/i.test(stem) && /^[^aeiouy]/i.test(rest) && !cpair(stem.slice(-1) + rest.charAt(0))) c.unshift({ t: stem + on + rest.replace(/^[^aeiouy]+/i, ''), ov: true });
  // A long first name cut to 3 letters plus a 2-letter tail hides both names: keep two syllables of A and B from its first vowel (Henri + enda).
  if (!sameC && rest.length <= 2 && a.parts.length > 2 && stem.length * 2.5 <= a.full.length) c.unshift({ t: a.parts[0] + a.parts[1] + b.full.replace(/^[^aeiouy]+/i, ''), ov: true });
  else if (!sameC && rest.length <= 2 && a.full.length >= 5 && /(er|[aeiou])$/i.test(a.full) && !/([^aeiou])\1[aeiou]$/i.test(a.full) && (a.full.replace(/(er|[aeiou]+)$/i, '') + rest).length <= 7) c.unshift({ t: a.full.replace(/(er|[aeiou]+)$/i, '') + rest, ov: true }); // keep all of A but its last vowel (Oliv + ic = Olivic)
  else if (!sameC && on && rest.length <= 2) { const ext = c.pop()!; ext.ov = true; c.unshift(ext); } // a 2-letter tail alone is too little of the second name (Pat + r + eb)
  // First names whose onsets share their last letter (Ph + Sh): A's onset + B from its first vowel (Pheila); a tail opening with a consonant cluster after a consonant loses it (Logan + brielle = Loganielle).
  const oa = /^[^aeiouy]+/i.exec(a.full)?.[0] ?? '', ob = /^[^aeiouy]+/i.exec(b.full)?.[0] ?? '';
  if (oa.length >= 2 && ob.length >= 2 && oa.toLowerCase() !== ob.toLowerCase() && oa.slice(-1).toLowerCase() === ob.slice(-1).toLowerCase()) c.unshift({ t: oa + b.full.slice(ob.length), ov: true });
  const cl = /^[^aeiouy]*[aeiouy]+([^aeiouy]{2,})([aeiouy].*)$/i.exec(b.full);
  if (cl && a.full.length <= 5 && /[^aeiouy]$/i.test(a.full) && /^[bcdfgkptv][lr]$/i.test(cl[1])) c.unshift({ t: a.full + cl[2], ov: true });
  if (WORD_NAMES.includes(a.full)) c.splice(0, c.length, { t: a.full + rest, ov: true }); // joke names are never cut: Fat + liam = Fatliam
  for (const x of c) {
    const s = x.t.replace(/(.)\1{2,}/gi, '$1$1').toLowerCase();
    const o = s.charAt(0).toUpperCase() + s.slice(1);
    if (blendOk(o, a, b, x.ov)) return o;
  }
  return '';
};

type Rng = () => number;
const pick = <T,>(a: T[], r: Rng): T => a[Math.floor(r() * a.length)];

/** A modifier's result; a result written with commas lists variants that are all fine ("Johnnie, Johny"), and one is picked. */
const applyMod = (m: NameModifier, n: NameEntry, r: Rng = Math.random): string | null => {
  const v = m.apply(n);
  if (!v || !v.includes(',')) return v;
  const opts = v.split(',').map((x) => x.trim()).filter(Boolean);
  return opts.length ? pick(opts, r) : null;
};
const byId = (id: string) => MODIFIERS.find((m) => m.id === id)!;
// -y after the first syllable is the common silly first name: it is listed three times so it is drawn about three times as often.
const FIRST_MODS = (() => {
  const l = MODIFIERS.filter((m) => m.role !== 'surname' && m.id !== 'y-whole');
  const y = l.find((m) => m.id === 'y')!;
  return [...l, y, y, y, byId('y-whole')];
})();
const SURNAME_BASE = MODIFIERS.filter((m) => m.role !== 'first' && m.id !== 'mc');
const MC_BASE = ['son', 's', 'ington', 'ton', 'erton', 'stein'].map(byId);

const startsWith = (v: string, letter: string) => v.charAt(0).toUpperCase() === letter;

/** A silly first (or middle) name starting with `letter`. */
function sillyFirst(pool: NameEntry[], r: Rng, letter: string, used: Set<string>, only?: NameEntry, rhyme = false): string {
  const byLetter = only ? [only] : pool.filter((n) => n.full[0].toUpperCase() === letter);
  for (let tries = 0; tries < 120; tries++) {
    if (!only && r() < 0.5 && !used.has('blend')) {
      // Search for a pair that actually blends (most random pairs fail the blend rules).
      let v: string | null = null;
      for (let k = 0; k < 150 && !v; k++) v = autoBlend(pick(byLetter, r), pick(pool, r)) || null;
      if (v && startsWith(v, letter)) {
        used.add('blend');
        // A blend takes modifiers like any other name (Billiam -> Billiamson), but only a stacked result that isn't already an existing name + modifier.
        // The options are filtered first, then the stacking roll is made.
        const blendEntry = { full: cap(v), parts: [cap(v)] };
        const stackable: { id: string; w: string }[] = [];
        for (const id of ['y-whole', 'o-whole', 'son', 'ton', 'ford', 'man']) {
          if (used.has(id)) continue;
          const w = applyMod(byId(id), blendEntry, r);
          if (w && !stackTaken(w)) stackable.push({ id, w });
        }
        if (stackable.length && r() < 0.35) {
          const st = pick(stackable, r);
          used.add(st.id);
          return cap(st.w);
        }
        return cap(v);
      }
    }
    if (letter === 'M' && !only && r() < 0.12) {
      // Mc works as a first name too: McBobby, McTim.
      const b2 = pick(pool, r);
      const m2 = r() < 0.5 ? pick(FIRST_MODS.filter((x) => x.id !== 'y-whole' && !used.has(x.id)), r) : null;
      const inner = m2 ? applyMod(m2, b2, r) : b2.full;
      if (inner) {
        if (m2) used.add(m2.id);
        return 'Mc' + cap(inner);
      }
    }
    const m = pick(FIRST_MODS, r);
    const base = pick(byLetter, r);
    if (used.has(m.id) || (rhyme && !keepsRhyme(m.id, base))) continue;
    const v = applyMod(m, base, r);
    if (v && startsWith(cap(v), letter)) {
      used.add(m.id);
      return cap(v);
    }
  }
  return pick(byLetter, r).full;
}

/** Which surname endings can sit on top of a first-name modifier (Leis): Bob + -o + -worth = Bobbosworth, Bob + -ster + -man = Bobsterman. */
const STACKS: Record<string, string[]> = {
  o: ['son', 'ton', 'stein', 'ski', 'worth', 'man'],
  s: ['son', 'ington', 'erton', 'stein', 'ski', 'worth', 'man', 'ford'],
  ster: ['son', 'ton', 'stein', 'ski', 'worth', 'man', 'ford'],
  erino: ['son', 'ski'],
};
/** A first-name modifier applied to a base, as a one-word name the surname endings can sit on (Timothy + -o -> "Timmo"). `ends`: only modifiers that may take one of these endings. */
function stackUnder(base: NameEntry, r: Rng, used: Set<string>, ends?: string[]): { id: string; entry: NameEntry } | null {
  const ok = FIRST_MODS.filter((x) => x.id !== 'y-whole' && !used.has(x.id) && (!ends || ends.some((e) => STACKS[x.id]?.includes(e))));
  if (!ok.length) return null;
  const m = pick(ok, r);
  const v = applyMod(m, base, r);
  return v ? { id: m.id, entry: { full: cap(v), parts: [cap(v)] } } : null;
}

/** A silly surname starting with `letter` (Mc- only fits M). */
function sillySurname(any: NameEntry[], r: Rng, letter: string, used: Set<string>, only?: NameEntry, rhyme = false): string {
  const byLetter = only ? [only] : any.filter((n) => n.full[0].toUpperCase() === letter);
  for (let tries = 0; tries < 120; tries++) {
    const roll = r();
    let v: string | null = null;
    const ids: string[] = [];
    let base = pick(byLetter, r);
    if (roll < 0.35) {
      // Mc goes on top of anything: McBob, McBobberino, McBobson, McTimmoton.
      if (letter !== 'M') continue;
      base = only ?? pick(any, r);
      if (rhyme) {
        const mod = pick(MC_BASE, r);
        if (used.has(mod.id) || !keepsRhyme(mod.id, base)) continue;
        const inner = applyMod(mod, base, r);
        v = inner ? 'Mc' + inner : null;
        ids.push(mod.id);
      } else {
        const under = r() < 0.4 ? stackUnder(base, r, used) : null;
        const entry = under ? under.entry : base;
        const ends = under ? (STACKS[under.id] ?? []) : SURNAME_BASE.map((x) => x.id);
        const mods = SURNAME_BASE.filter((x) => !used.has(x.id) && ends.includes(x.id) && x.id !== 'ton');
        const mod = r() < 0.6 && mods.length ? pick(mods, r) : null;
        const inner = mod ? applyMod(mod, entry, r) : entry.full;
        v = inner ? 'Mc' + inner : null;
        if (under) ids.push(under.id);
        if (mod) ids.push(mod.id);
      }
    } else {
      const mod = pick(SURNAME_BASE, r);
      if (used.has(mod.id) || (rhyme && !keepsRhyme(mod.id, base))) continue;
      if (mod.id === 'ton' && r() < 0.7) continue; // -ton is rare
      // Surname endings stack on a first-name modifier too, for the combinations that work: Timothy -> Timmoton.
      const under = r() < 0.25 && !rhyme ? stackUnder(base, r, used, [mod.id]) : null;
      const entry = under ? under.entry : base;
      v = applyMod(mod, entry, r);
      if (under) ids.push(under.id);
      ids.push(mod.id);
    }
    if (v && startsWith(cap(v), letter)) {
      ids.forEach((i) => used.add(i));
      return cap(v);
    }
  }
  return cap((() => { const m = pick(SURNAME_BASE, r); return applyMod(m, pick(byLetter, r), r); })() ?? pick(byLetter, r).full);
}

/**
 * Names whose first syllables really rhyme (hand-picked: spelling alone fools you, Garry does not rhyme with Jerry).
 * Each group is a set of base names that all share that one sound.
 */
const RHYME_GROUPS: string[][] = [
  ['Jim', 'Tim', 'Kim'], ['Bob', 'Rob'], ['Ted', 'Fred'], ['Dan', 'Stan', 'Jan', 'Nan'], ['Don', 'Ron', 'Jon'], ['Ken', 'Ben', 'Jen', 'Gwen'],
  ['Terry', 'Gerry', 'Kerry', 'Terri'], ['Barry', 'Harry', 'Larry', 'Carrie'], ['Sam', 'Pam', 'Cam'], ['Chad', 'Brad'], ['Jack', 'Zack'],
  ['Rick', 'Nick'], ['Bill', 'Will', 'Jill', 'Phil'], ['Hank', 'Frank'], ['Jess', 'Tess', 'Bess'], ['Greg', 'Meg', 'Peg'], ['Seth', 'Beth'],
  ['Shawn', 'Sean', 'Dawn'], ['Jean', 'Dean'], ['Jake', 'Blake'], ['Wayne', 'Jane'], ['Claire', 'Blair'], ['Carl', 'Pearl'], ['Keith', 'Faith'], ['Al', 'Cal'],
];
/** Whether a modifier keeps the sound of the first syllable (the ones that use the whole name, like -son on Donald, break the rhyme). */
const keepsRhyme = (modId: string, base: NameEntry): boolean => {
  if (modId === 'y-whole') return false;
  if (modId === 'son' || modId === 's' || modId === 'mc') return single(base);
  return true;
};

/**
 * A fresh silly full name: first and surname, sometimes with a middle name ("Billy Bobbington"). No modifier is used twice in one name,
 * but the same base name may come back ("Jerry Jerrison"). The names either all start with the same letter, or rhyme ("Gerry Terrison");
 * in a set with a middle name the one that doesn't rhyme just matches the starting letter of either of the others ("Gerry Terry Gerrison").
 */
export function randomSillyName(r: Rng = Math.random): string {
  // Male and female names mix freely within one name set: each name picks its own list.
  const any = [...MALE_NAMES, ...FEMALE_NAMES];
  const pool = any;
  const used = new Set<string>();
  if (r() < 0.3) {
    // Rhyming set: two base names from one rhyme group, starting with different letters.
    const byName = (f: string) => any.find((n) => n.full === f);
    const groups = RHYME_GROUPS.filter((g) => new Set(g.filter(byName).map((f) => f[0])).size > 1);
    const g = pick(groups, r).filter((f) => byName(f));
    const a = pool.filter((n) => g.includes(n.full));
    if (a.length) {
      const first0 = pick(a, r);
      const others = g.map((f) => byName(f)!).filter((n) => n.full[0] !== first0.full[0]);
      const b = pick(others, r);
      const la = first0.full[0].toUpperCase();
      const lb = b.full[0].toUpperCase();
      const first = sillyFirst(pool, r, la, used, first0, true);
      const middle = r() < 0.35 ? sillyFirst(pool, r, r() < 0.5 ? la : lb, used) : '';
      const last = sillySurname(any, r, lb, used, b, true);
      // The rhyming pair always sits side by side; a middle name goes before the pair or after it.
      return (middle && r() < 0.5 ? [middle, first, last] : [first, last, middle]).filter(Boolean).join(' ');
    }
  }
  const count = (l: NameEntry[], c: string) => l.filter((n) => n.full[0].toUpperCase() === c).length;
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').filter((c) => count(pool, c) >= 3 && count(any, c) >= 3);
  const letter = pick(letters, r);
  const first = sillyFirst(pool, r, letter, used);
  const middle = r() < 0.35 ? sillyFirst(pool, r, letter, used) : '';
  const last = sillySurname(any, r, letter, used);
  return [first, middle, last].filter(Boolean).join(' ');
}
