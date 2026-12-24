// The conversation the context-window page packs: a visitor of the made-up tool library (HANDBOOK in library.js) wants to put up a shelf. Written for
// the page. FACTS: questions whose answers stand in known places of it. No page code here.
export const RULES = 'You are the helper of the Lantern Tool Library. Answer in plain words, in two or three sentences. Use the pages of the handbook below when they help. Never promise a delivery: the library does not deliver. If you are not sure, send people to the desk.';
/** Ten messages of the visitor and the helper's answers, in turns. */
export const TALK = [
  ['Hello, my name is Ines. I want to put up a bookshelf for my daughter.', 'Welcome to the library! A bookshelf is a good first job. What is the wall made of?'],
  ['The wall is old brick with plaster on top. It is an outside wall, so I would rather not come out on the other side.', 'For brick you need a hammer drill and a masonry bit. An 8 millimetre bit fits the usual wall plugs. Do not drill deeper than 60 millimetres and you will stay well inside the wall.'],
  ['The shelf is 90 centimetres wide and it will carry heavy books. How many brackets should I use?', 'Use three brackets, one at each end and one in the middle. A long board bends under heavy books. Put the screws into the brick, not into the plaster.'],
  ['I have never held a hammer drill. I am left-handed, if that matters.', 'Then you need the short lesson first. It is free and lasts 20 minutes. The drill works the same in either hand, but turn the side handle over before you start.'],
  ['When is the next lesson, and is there a place to leave a bicycle?', 'The lessons are every Saturday at 11. There are stands for bicycles in the yard. Be there a little before, because the benches fill up.'],
  ['Good, I will be there on Saturday. My card number is 4417, in case you want to put the drill aside for me.', 'I have put one hammer drill and one masonry bit aside. We keep them for two days. Would you like a level as well?'],
  ['Yes, a level would be good. What do I need to wear?', 'Wear goggles, because brick throws dust and chips. A hammer drill is loud, so take ear protection too. We lend both for nothing.'],
  ['I have been up the ladder again. The shelf will be 120 centimetres wide after all.', 'Good that you measured twice. Then take four brackets instead of three. The two in the middle should stand evenly between the ends.'],
  ['My brother is coming to help. He is allergic to dust, so do you have masks?', 'I am not sure about masks, so please ask at the desk. A damp cloth under the drill catches much of the dust. Open a window as well.'],
  ['Can we use one of your benches to cut the board?', 'Yes, the first booking of a bench each week is free, for two hours. The table saw stands in the same room. Clean the bench before you leave.'],
];
export const ASK = 'How long can I keep the drill, and what do I pay if I am late?';
/** What to look for in the window: the words that hold the answer, and where they were said. n: the thing as part of a sentence. `was`: words said earlier that are no longer true. */
export const FACTS = [
  { q: 'What is never promised?', n: 'the rule about deliveries', a: 'Never promise a delivery', at: 'instructions' },
  { q: 'What is her name?', n: 'her name', a: 'my name is Ines' },
  { q: 'Who is the shelf for?', n: 'who the shelf is for', a: 'for my daughter' },
  { q: 'What is the wall made of?', n: 'what the wall is made of', a: 'old brick' },
  { q: 'How deep may she drill?', n: 'how deep she may drill', a: '60 millimetres' },
  { q: 'Which hand does she use?', n: 'which hand she uses', a: 'left-handed' },
  { q: 'What is her card number?', n: 'her card number', a: '4417' },
  { q: 'How wide is the shelf?', n: 'the width of the shelf', a: '120 centimetres', was: '90 centimetres' },
  { q: 'Who cannot stand dust?', n: 'who cannot stand dust', a: 'allergic to dust' },
  { q: 'What does a late drill cost?', n: 'the price of a late drill', a: '2 pounds a day', at: 'handbook' },
];
