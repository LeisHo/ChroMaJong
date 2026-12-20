/**
 * Silly name generator for the default player name ("Donny McDonaldson", "Jimothy Timothy").
 * Names are written with "|" between syllables so the modifiers know where the first syllable ends.
 * A modifier is a small rule that turns a real name into a silly one; names it doesn't fit return null.
 */
export interface NameEntry {
  full: string;
  parts: string[];
}
const entry = (s: string): NameEntry => ({ full: s.replace(/\|/g, ''), parts: s.split('|') });

export const MALE_NAMES = [
  'Bob', 'Jim', 'Tim', 'Tom', 'Dan', 'Don', 'Ron', 'Ted', 'Fred', 'Greg', 'Doug', 'Chad', 'Brad', 'Rob', 'Bill', 'Will', 'Phil', 'Sam', 'Max',
  'Hank', 'Carl', 'Walt', 'Gus', 'Stan', 'Lou', 'Moe', 'Ned', 'Hugh', 'Kyle', 'Dale', 'Earl', 'Glen', 'Jack', 'Joe', 'Ken', 'Lee', 'Mike', 'Pete',
  'Rick', 'Seth', 'Tim|o|thy', 'Don|ald', 'Rob|ert', 'Wil|liam', 'Jon|a|than', 'Rich|ard', 'Chris|to|pher', 'Ben|ja|min', 'Al|bert', 'Mi|chael',
  'Ste|ven', 'Ken|neth', 'An|drew', 'Nich|o|las', 'Ger|ald', 'Ray|mond', 'Der|ek', 'Ed|ward', 'Wal|ter', 'Gor|don', 'Ar|thur', 'Gil|bert',
  'Her|bert', 'Fran|cis', 'Lar|ry', 'Ter|ry', 'Ger|ry', 'Bar|ry', 'Har|ry', 'Pat|rick', 'Law|rence', 'Mal|colm', 'Nor|man', 'Ron|ald', 'Vin|cent',
  'Zach|a|ry', 'Abe', 'Al', 'Art', 'Axel', 'Bart', 'Ben', 'Bert', 'Boyd', 'Burt', 'Cal', 'Cass', 'Chip', 'Clay', 'Clyde', 'Cole', 'Cliff', 'Curt',
  'Dave', 'Dean', 'Drew', 'Dirk', 'Dwight', 'Ed', 'Eli', 'Evan', 'Finn', 'Floyd', 'Gabe', 'Gary', 'Gene', 'Hal', 'Hans', 'Herb', 'Hugo', 'Ian',
  'Ike', 'Ivan', 'Jake', 'Jay', 'Jeff', 'Jed', 'Jon', 'Josh', 'Karl', 'Kirk', 'Lance', 'Lars', 'Leo', 'Lyle', 'Mark', 'Matt', 'Mel', 'Milo', 'Nate',
  'Neil', 'Nick', 'Norm', 'Otis', 'Owen', 'Paul', 'Perry', 'Ray', 'Reed', 'Rex', 'Rudy', 'Russ', 'Ryan', 'Saul', 'Scott', 'Sid', 'Stu', 'Todd',
  'Troy', 'Vern', 'Wade', 'Wes', 'Zeke', 'Zane', 'Aa|ron', 'Al|an', 'Al|fred', 'Am|brose', 'Ant|o|ny', 'Au|gus|tus', 'Ben|ny', 'Cal|vin',
  'Cam|er|on', 'Clar|ence', 'Clif|ford', 'Co|lin', 'Cor|nel|ius', 'Dan|iel', 'Dav|id', 'Den|nis', 'Dun|can', 'El|vis', 'El|mer', 'Ern|est',
  'Eu|gene', 'Ev|er|ett', 'Fer|di|nand', 'Flet|cher', 'Fran|klin', 'Fred|er|ick', 'Gar|rett', 'Geof|frey', 'Gra|ham', 'Gre|go|ry', 'Hor|ace',
  'Ho|ward', 'Hum|phrey', 'Ja|cob', 'Ja|son', 'Jer|e|my', 'Jo|seph', 'Jus|tin', 'Ke|vin', 'Lamb|ert', 'Leon|ard', 'Lew|is', 'Lin|coln', 'Lu|ther',
  'Mar|tin', 'Mat|thew',
].map(entry);

export const FEMALE_NAMES = [
  'Sue', 'Ann', 'Amy', 'Meg', 'Kim', 'Liz', 'Pam', 'Deb', 'Jan', 'Joy', 'Pat', 'Gail', 'Jill', 'Kate', 'Jane', 'Jess', 'Beth', 'Fay', 'Rose', 'Dot',
  'Peg', 'Lil', 'Nan', 'Tess', 'Dawn', 'Faith', 'Gwen', 'Hope', 'Iris', 'June', 'Kay', 'Lynn', 'Mae', 'Nell', 'Ruth', 'Tina', 'Vera', 'Zoe',
  'Eliz|a|beth', 'Jen|ni|fer', 'Sa|man|tha', 'Mar|ga|ret', 'Cath|er|ine', 'Vic|to|ri|a', 'Ste|pha|nie', 'Bar|ba|ra', 'Pa|tri|cia', 'Deb|o|rah',
  'Nat|a|lie', 'Re|bec|ca', 'Mi|chelle', 'Jac|que|line', 'Chris|tine', 'Ka|ren', 'Sa|rah', 'Han|nah', 'Ju|li|a', 'Hen|ri|et|ta', 'Ger|trude',
  'Phyl|lis', 'Mil|dred', 'Bet|ty', 'Pol|ly', 'Sal|ly', 'Dol|ly', 'Mol|ly', 'Lau|ra', 'Al|ice', 'Em|i|ly', 'Ol|i|via', 'Wil|ma', 'Abby', 'Ada',
  'Aggie', 'Alma', 'Anna', 'Avis', 'Bea', 'Bree', 'Cara', 'Cass', 'Cleo', 'Clio', 'Cora', 'Cyd', 'Dee', 'Di', 'Edna', 'Elsa', 'Emma', 'Enid', 'Erin',
  'Eve', 'Gert', 'Gina', 'Ida', 'Ina', 'Ivy', 'Jade', 'Jean', 'Jo', 'Lana', 'Lea', 'Lena', 'Lisa', 'Lola', 'Lori', 'Lucy', 'Lulu', 'Mia', 'Mimi',
  'Nora', 'Opal', 'Pearl', 'Penny', 'Pia', 'Rae', 'Rena', 'Rhea', 'Rita', 'Rona', 'Sky', 'Sara', 'Tara', 'Una', 'Uma', 'Val', 'Viv', 'Wynn', 'Yoko',
  'Zelda', 'A|bi|gail', 'Ag|nes', 'A|da|line', 'Al|ex|an|dra', 'A|man|da', 'An|drea', 'An|ge|la', 'An|ge|li|ca', 'An|toi|nette', 'Ar|i|el',
  'Au|drey', 'Beat|rice', 'Be|ver|ly', 'Bri|an|na', 'Bri|dget', 'Brit|ta|ny', 'Cam|i|lla', 'Car|o|line', 'Car|rie', 'Char|lotte', 'Cher|yl',
  'Clau|dette', 'Con|stance', 'Cyn|thi|a', 'Dai|sy', 'Di|a|na', 'Do|ris', 'Dor|o|thy', 'E|dith', 'El|ea|nor', 'El|la', 'El|o|ise', 'Es|ther',
  'Eu|ni|ce', 'Flo|ra', 'Flor|ence', 'Fran|ces', 'Gen|e|vieve', 'Geor|gi|a', 'Gla|dys', 'Gra|ce', 'Gre|ta', 'Hel|en', 'Hil|da', 'Ing|rid', 'Ir|ene',
  'Is|a|bel', 'Jo|an|na', 'Jo|sie', 'Ju|dith', 'Kath|leen', 'Lil|ian', 'Lin|da', 'Lo|ret|ta', 'Lu|cille', 'Ma|bel', 'Mar|i|lyn', 'Mar|tha',
  'Mau|reen', 'Mel|is|sa', 'Mi|ran|da', 'Mo|ni|ca', 'Na|o|mi', 'Ni|co|la', 'Nor|ma', 'Oc|ta|vi|a', 'Pa|me|la', 'Pau|line', 'Pru|dence',
].map(entry);

/** "Bob" + vowel suffix -> "Bobb": the last consonant is doubled after a single vowel (not after "ll", "ss", ...). */
const grow = (stem: string, suffix: string): string => {
  if (/e$/i.test(stem) && /[aeiou]/i.test(suffix[0])) return stem.slice(0, -1) + suffix; // Sue + erino = Suerino
  const m = /^[^aeiou]+[aeiou]([^aeiouwxy])$/i.exec(stem);
  if (m && /[aeiouy]/i.test(suffix[0]) && stem[stem.length - 2].toLowerCase() !== m[1].toLowerCase()) return stem + m[1] + suffix;
  return stem + suffix;
};
const stemOf = (n: NameEntry) => n.parts[0];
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

const suffixOnStem = (suffix: string) => (n: NameEntry) => grow(stemOf(n), suffix);

export const MODIFIERS: NameModifier[] = [
  { id: 'y', label: '-y after the first syllable', role: 'first', rule: 'Adds -y to the first syllable and drops the rest (Donald → Donny, Timothy → Timmy); the last consonant doubles after one short vowel. Used most of the time. Names already ending in -y/-ie are skipped.', apply: (n) => (endsY(n.full) ? null : grow(stemOf(n).length < 3 ? n.full : stemOf(n), 'y')) },
  { id: 'y-whole', label: '-y on the whole name (rare)', role: 'first', rule: 'Adds -y to the end of the whole name (Donald → Donaldy). Picked far less often than the first-syllable -y.', apply: (n) => (endsY(n.full) || single(n) ? null : grow(n.full, 'y')) },
  { id: 'o', label: '-o after the first syllable', role: 'first', rule: 'One-syllable names only: adds -o (Bob → Bobbo).', apply: (n) => (single(n) ? grow(n.full, 'o') : null) },
  { id: 's', label: '-s after the first syllable', role: 'both', rule: 'One-syllable names only: adds -s (Bob → Bobs).', apply: (n) => (single(n) && !/s$/i.test(n.full) ? n.full + 's' : null) },
  { id: 'rep', label: 'Syllable repetition', role: 'both', rule: 'One-syllable names only: the name is said twice with a hyphen (Bob → Bob-Bob).', apply: (n) => (single(n) ? `${n.full}-${n.full}` : null) },
  { id: 'ster', label: '-ster', role: 'first', rule: 'Adds -ster to the first syllable.', apply: suffixOnStem('ster') },
  { id: 'erino', label: '-erino', role: 'first', rule: 'Adds -erino to the first syllable.', apply: suffixOnStem('erino') },
  { id: 'ius', label: '-ius', role: 'first', rule: 'Adds -ius to the first syllable, like a Roman emperor.', apply: suffixOnStem('ius') },
  { id: 'ez', label: '-ez', role: 'first', rule: 'Adds -ez to the first syllable.', apply: suffixOnStem('ez') },
  { id: 'son', label: '-son', role: 'surname', rule: 'Adds -son to the whole name (Donald → Donaldson). Names ending in s are skipped.', apply: (n) => (/s$/i.test(n.full) ? null : n.full + 'son') },
  { id: 'ington', label: '-ington', role: 'surname', rule: 'Adds -ington to the first syllable (the last consonant doubles after one short vowel).', apply: suffixOnStem('ington') },
  { id: 'erton', label: '-erton', role: 'surname', rule: 'Adds -erton to the first syllable.', apply: suffixOnStem('erton') },
  { id: 'stein', label: '-stein', role: 'surname', rule: 'Adds -stein to the first syllable.', apply: suffixOnStem('stein') },
  { id: 'ski', label: '-ski', role: 'surname', rule: 'Adds -ski to the first syllable.', apply: suffixOnStem('ski') },
  { id: 'worth', label: '-worth', role: 'surname', rule: 'Adds -worth to the first syllable.', apply: suffixOnStem('worth') },
  { id: 'man', label: '-man', role: 'surname', rule: 'Adds -man to the first syllable.', apply: suffixOnStem('man') },
  { id: 'ford', label: '-ford', role: 'surname', rule: 'Adds -ford to the first syllable.', apply: suffixOnStem('ford') },
  { id: 'o-prefix', label: "O'- prefix", role: 'surname', rule: "Puts O' in front of the whole name (Bob → O'Bob). Can be stacked with the other surname modifiers.", apply: (n) => "O'" + n.full },
  { id: 'mc', label: 'Mc- prefix', role: 'surname', rule: 'Puts Mc in front. Stackable: it also goes on top of -son, -s, -ington, -erton, -stein and the plain name (McBob, McBobson, McBobs).', apply: (n) => 'Mc' + n.full },
];

/** Bill + William = Billiam: the first syllable of A, then B without its first syllable. B needs two or more syllables. */
export const blend = (a: NameEntry, b: NameEntry): string | null => {
  if (a.full === b.full || b.parts.length < 2) return null;
  const rest = b.parts.slice(1).join('');
  if (rest.length < 3 || !/[aeiou]/i.test(rest)) return null;
  const stem = stemOf(a);
  // Bill + William: the shared letter is written once (Billiam).
  return stem[stem.length - 1].toLowerCase() === rest[0].toLowerCase() ? stem + rest.slice(1) : stem + rest;
};

type Rng = () => number;
const pick = <T,>(a: T[], r: Rng): T => a[Math.floor(r() * a.length)];

const byId = (id: string) => MODIFIERS.find((m) => m.id === id)!;
// -y after the first syllable is the common silly first name: it is listed three times so it is drawn about three times as often.
const FIRST_MODS = (() => {
  const l = MODIFIERS.filter((m) => m.role !== 'surname' && m.id !== 'y-whole');
  const y = l.find((m) => m.id === 'y')!;
  return [...l, y, y, y, byId('y-whole')];
})();
const SURNAME_BASE = MODIFIERS.filter((m) => m.role !== 'first' && m.id !== 'mc' && m.id !== 'o-prefix');
const MC_BASE = ['son', 's', 'ington', 'erton', 'stein'].map(byId);

function sillyFirst(pool: NameEntry[], r: Rng): string {
  for (let tries = 0; tries < 40; tries++) {
    if (r() < 0.35) {
      const v = blend(pick(pool, r), pick(pool, r));
      if (v) return cap(v);
    }
    const v = pick(FIRST_MODS, r).apply(pick(pool, r));
    if (v) return cap(v);
  }
  return pick(pool, r).full;
}

function sillySurname(pool: NameEntry[], r: Rng): string {
  for (let tries = 0; tries < 40; tries++) {
    const n = pick(pool, r);
    const roll = r();
    let v: string | null;
    if (roll < 0.35) {
      const base = pick(MC_BASE, r).apply(n);
      v = base ? 'Mc' + base : null;
    } else if (roll < 0.4) {
      v = "O'" + (pick(SURNAME_BASE, r).apply(n) ?? n.full);
    } else if (roll < 0.5) {
      v = blend(n, pick(pool, r));
    } else {
      v = pick(SURNAME_BASE, r).apply(n);
    }
    if (v) return cap(v);
  }
  return 'McBobson';
}

/** A fresh silly full name: first and surname, sometimes with a middle name. */
export function randomSillyName(r: Rng = Math.random): string {
  const pool = r() < 0.5 ? MALE_NAMES : FEMALE_NAMES;
  const any = [...MALE_NAMES, ...FEMALE_NAMES];
  const first = sillyFirst(pool, r);
  const last = sillySurname(any, r);
  if (r() < 0.25) return `${first} ${sillyFirst(pool, r)} ${last}`;
  return `${first} ${last}`;
}
