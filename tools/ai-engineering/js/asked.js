// Thirty questions people might ask of the 54 notes, for the pages about joining two searches and about grading them.
// They were written, and the right notes marked by hand, before any search was run on them, and none was dropped afterwards.
// A mark of 2: this note answers the question. 1: it helps, but does not answer it alone. Every other note counts as 0.
import { LIBRARY } from './library.js';

const at = title => { const n = LIBRARY.find(d => d.title === title); if (!n) throw new Error('no note called ' + title); return n.id; };
const Q = (short, q, answers, helps = []) => ({ short, q, marks: new Map([...answers.map(t => [at(t), 2]), ...helps.map(t => [at(t), 1])]) });
export const ASKED = [
  // asked with a name that stands in the note
  Q('Cristofori', 'what did Cristofori build', ['The piano']),
  Q('Olympus Mons', 'how tall is Olympus Mons', ['Mars']),
  Q('Maillard', 'what is the Maillard reaction', ['Why toast is brown']),
  Q('Mariana Trench', 'how deep is the Mariana Trench', ['The deep sea']),
  Q('rosin', 'what does rosin do', ['The violin']),
  Q('Mark II', 'what happened to the Harvard Mark II', ['Debugging']),
  Q('SQL', 'what is SQL good for', ['Databases']),
  Q('Arctic tern', 'where does the Arctic tern live', ['Migrating birds']),
  // asked in other words than the note's own
  Q('plane', 'how does a plane stay up', ['Aeroplanes']),
  Q('high temperature', 'my child has a high temperature', ['Fever']),
  Q('spicy', 'what helps when food is too spicy', ['Chilli peppers']),
  Q('login', 'how do I stop thieves guessing my login', ['Passwords']),
  Q('see at night', 'which animals see well at night', ['Cats'], ['The deep sea']),
  Q('espresso', 'can I drink an espresso before bed', ['Sleep']),
  Q('boats', 'why do heavy boats not go under', ['Ships']),
  Q('puppy sweets', 'can I give sweets to my puppy', ['Chocolate'], ['Dogs']),
  Q('no petrol', 'which vehicle runs without petrol', ['Cars'], ['Bicycles']),
  Q('biggest', 'what is the biggest creature in the world', ['Whales']),
  Q('colder', 'why is it colder in winter', ['Seasons'], ['Snow']),
  Q('storm', 'how far away is the storm', ['Lightning']),
  Q('learn', 'how does a computer program learn from its mistakes', ['Neural networks']),
  Q('wifi', 'how does a message travel over wifi', ['The internet']),
  Q('cold', 'which medicine cures a cold', ['Antibiotics'], ['Fever']),
  Q('jab', 'how does a jab protect me from disease', ['Vaccines']),
  Q('breathe', 'could you breathe on the Moon', ['The Moon']),
  Q('black keys', 'which instrument has black and white keys', ['The piano']),
  Q('crashes', 'what do I do when my code crashes', ['Debugging']),
  Q('jam', 'why do cars get stuck for no reason', ['Traffic lights']),
  Q('thread', 'which animal makes the strongest thread', ['Spiders']),
  Q('fly', 'how do planes and birds fly', ['Aeroplanes'], ['Migrating birds']),
];

// Ten more, each with several notes that belong to the answer, for the page about grading: with one right note only, every measure
// follows its place and they can hardly disagree. Written and marked in the same way, before any search was run on them.
export const MANY = [
  Q('sea animals', 'animals that live in the sea', ['Whales', 'The octopus', 'Coral reefs'], ['The deep sea']),
  Q('doctor', 'when should I see a doctor', ['Fever'], ['Broken bones', 'The heart', 'Antibiotics']),
  Q('strings', 'which instruments have strings', ['The guitar', 'The violin', 'The piano']),
  Q('road safety', 'what keeps people safe on the road', ['Bicycles', 'Cars'], ['Traffic lights']),
  Q('storms', 'what happens in a storm', ['Hurricanes', 'Lightning'], ['Rain']),
  Q('finding the way', 'how do animals find their way', ['Migrating birds', 'Honey bees'], ['Cats']),
  Q('steel', 'what is made of steel', ['The piano', 'Trains', 'Ships']),
  Q('the Sun', 'what does the Sun do for us', ['The Sun'], ['Seasons', 'Rainbows', 'Tides']),
  Q('milk', 'what is made from milk', ['Cheese'], ['Chocolate']),
  Q('storing', 'how does a computer store things', ['Bits and bytes', 'Databases'], ['Passwords']),
];
