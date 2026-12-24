// The texts the AI engineering pages search. Written for these pages; no text is fetched from anywhere.
// LIBRARY: 54 short notes of general knowledge, six on each of nine topics.
// QUESTIONS: things a visitor might ask of the library, with the notes that answer them (judged by hand).
// HANDBOOK: eight longer pages of rules for a made-up tool-lending library, for the pages about chunking and RAG.
// HANDBOOK_QA: questions about the handbook, the page that answers each, and the words that are the answer.

const N = (topic, title, text) => ({ topic, title, text });
export const LIBRARY = [
  N('space', 'The Moon', 'The Moon goes around the Earth in about 27 days. It has no air, so its sky is black even by day. The same side always faces us, because the Moon turns once in the same time it takes to go around.'),
  N('space', 'Mars', 'Mars is called the red planet because its soil is full of iron oxide, which is rust. It has two small moons and the tallest volcano we know of, Olympus Mons. Rovers drive across its surface looking for signs of ancient water.'),
  N('space', 'The Sun', 'The Sun is a star. In its core, hydrogen turns into helium and gives off the energy that reaches us as light and heat. Sunlight takes about eight minutes to reach the Earth.'),
  N('space', 'Black holes', 'A black hole is a place where gravity is so strong that not even light can get out. Many form when a very heavy star collapses at the end of its life. We find them by watching how nearby stars and gas move.'),
  N('space', 'Telescopes', 'A telescope gathers light from far away and brings it to a focus. A wider mirror collects more light, so it shows fainter stars and galaxies. A telescope in orbit sees more sharply, because there is no air to blur the view.'),
  N('space', 'Rockets', 'A rocket pushes hot gas out of its engine and is pushed the other way. To stay in orbit around the Earth a spacecraft must fly sideways at about 28,000 kilometres an hour. It keeps falling, but the ground curves away beneath it just as fast.'),

  N('ocean', 'Tides', 'On most coasts the sea rises and falls twice a day. These tides are caused mostly by the pull of the Moon, and partly by the Sun. When both pull in line, at new moon and full moon, the high tide is highest.'),
  N('ocean', 'Coral reefs', 'Coral reefs are built by tiny animals that leave hard skeletons of limestone behind. Reefs cover less than one percent of the ocean floor, yet about a quarter of all sea fish depend on them. When the water gets too warm, corals lose their colour, which is called bleaching.'),
  N('ocean', 'Whales', 'Whales are mammals, not fish. They breathe air through a blowhole and feed their calves milk. The blue whale is the largest animal that has ever lived, and it feeds on krill, small creatures that look like shrimp.'),
  N('ocean', 'The deep sea', 'Below about 200 metres, sunlight in the ocean fades out. In the dark below, many fish make their own light. The deepest place we know is in the Mariana Trench, nearly eleven kilometres down.'),
  N('ocean', 'The octopus', 'An octopus has three hearts, blue blood and eight arms. It can change the colour and the texture of its skin in less than a second to hide. In aquariums, octopuses have opened jars and slipped out of their tanks.'),
  N('ocean', 'Salt water', 'The sea is salty because rivers carry dissolved minerals from rocks into the ocean. When the water evaporates, the salt stays behind. A litre of sea water holds about 35 grams of salt, and drinking it makes you thirstier.'),

  N('cooking', 'Bread', 'Bread rises because yeast eats the sugar in the dough and gives off carbon dioxide. Kneading the dough builds gluten, a stretchy protein that traps the bubbles. The heat of the oven then sets the loaf.'),
  N('cooking', 'Boiling an egg', 'An egg sets when heat makes its proteins unfold and stick together. The white sets first and the yolk follows at a slightly higher temperature. Cook it too long and the white turns rubbery and a green ring forms around the yolk.'),
  N('cooking', 'Why toast is brown', 'Toast, roast coffee and fried onions turn brown and smell good for the same reason, the Maillard reaction. Proteins and sugars react when the surface gets hotter than about 140 degrees. Water keeps food near 100 degrees, so boiled food stays pale.'),
  N('cooking', 'Cheese', 'Cheese is made from milk. Rennet or an acid makes the milk separate into solid curds and watery whey. The curds are salted, pressed and left to age, while bacteria and mould give each cheese its own taste.'),
  N('cooking', 'Chilli peppers', 'Chilli peppers feel hot because of capsaicin, a chemical that fools the nerves that sense heat. Water does not help, because capsaicin hardly dissolves in it. Milk or yoghurt takes the burn away.'),
  N('cooking', 'Chocolate', 'Chocolate comes from the beans of the cacao tree. The beans are fermented, dried, roasted and ground. Dark chocolate has more cocoa and less sugar than milk chocolate, and all chocolate is poisonous to dogs.'),

  N('health', 'The heart', 'The heart is a muscle that pumps blood around the body. A resting heart beats about 60 to 100 times a minute. A doctor or physician can listen to it with a stethoscope, or record its electric signal.'),
  N('health', 'Vaccines', 'A vaccine trains the immune system before the real germ arrives. It shows the body a harmless piece of a virus, or a weakened form, and the body learns to make antibodies. Edward Jenner gave the first one, against smallpox, in 1796.'),
  N('health', 'Sleep', 'Adults need at least seven hours of sleep. While we sleep, the brain stores memories and clears away waste. Bright light and coffee late in the evening make it harder to fall asleep.'),
  N('health', 'Antibiotics', 'Antibiotics kill bacteria or stop them growing. They do nothing against a virus, so a doctor will not prescribe this medicine for a cold or the flu. Alexander Fleming discovered penicillin in 1928, in a mould that had spoiled his experiment.'),
  N('health', 'Fever', 'A fever is a body temperature above about 38 degrees. The body turns up its own heat to fight an infection. The patient should rest, drink plenty of water, and see a doctor or physician if the fever lasts more than three days.'),
  N('health', 'Broken bones', 'An adult has 206 bones. A broken bone heals by itself, as long as a cast holds the pieces still while it does. Exercise and calcium keep the skeleton strong, and an x-ray lets a physician see the break.'),

  N('computers', 'Bits and bytes', 'A computer stores everything as bits, and each bit is either 0 or 1. Eight bits make a byte, which can hold 256 different values. Letters, pictures and sound are all turned into numbers first.'),
  N('computers', 'Passwords', 'A long password is harder to guess than a short one full of odd symbols. A website should store a salted hash of the password and never the password itself. A password manager lets you use a different one for every account.'),
  N('computers', 'Neural networks', 'A neural network is a chain of simple sums with adjustable weights. Training shows it examples, measures the error, and moves every weight a little to make the error smaller. After many steps it can recognise pictures or translate text.'),
  N('computers', 'The internet', 'The internet sends data in small packets. Routers pass each packet from one network to the next until it reaches the right address. If a packet is lost on the way, the sender sends it again.'),
  N('computers', 'Databases', 'A database keeps records in tables of rows and columns. An index works like the one at the back of a book, letting the computer find a row without reading the whole table. SQL is the usual language for asking it questions.'),
  N('computers', 'Debugging', 'A bug is a mistake in a program. To debug it, make the fault happen again, find where it starts, change one thing and test. In 1947 engineers taped a real moth into the logbook of the Harvard Mark II computer after it jammed a relay.'),

  N('weather', 'Rain', 'Warm air can hold more water vapour than cold air. When it rises and cools, the vapour turns into tiny droplets and makes a cloud. When the droplets join and grow heavy enough, they fall as rain.'),
  N('weather', 'Lightning', 'Lightning is a giant electric spark between a cloud and the ground, or between two clouds. It heats the air so fast that the air expands with a bang, and that is thunder. Count the seconds between flash and thunder and divide by three to get the distance in kilometres.'),
  N('weather', 'Rainbows', 'A rainbow appears when sunlight enters drops of rain, bounces off the back of each drop and comes out split into colours. To see one, stand with the Sun behind you and the rain in front of you. Red is always on the outside of the main bow.'),
  N('weather', 'Hurricanes', 'A hurricane is a huge storm that takes its energy from warm sea water. Winds of at least 119 kilometres an hour spin around a calm eye. In the western Pacific the same kind of storm is called a typhoon.'),
  N('weather', 'Snow', 'Snow crystals grow inside clouds when water vapour freezes onto a speck of dust. They have six sides because of the way water molecules lock together in ice. Fresh snow is mostly trapped air, which is why it keeps the ground beneath it from getting colder.'),
  N('weather', 'Seasons', 'Seasons happen because the Earth leans by about 23 degrees. The half that leans towards the Sun has long days and summer, while the other half has winter. The distance to the Sun hardly matters.'),

  N('music', 'What sound is', 'Sound is air shaking back and forth. Fast shaking gives a high note and slow shaking gives a low one. Most orchestras tune to a note that shakes about 440 times a second.'),
  N('music', 'The piano', 'A modern piano has 88 keys. Pressing a key throws a felt hammer against steel strings, and a harder press gives a louder note. Bartolomeo Cristofori built the first one in Italy around the year 1700.'),
  N('music', 'The guitar', 'A guitar usually has six strings. Pressing a string against a fret makes the shaking part shorter, so the note goes up. An electric guitar has magnets under the strings that turn the shaking into an electric signal.'),
  N('music', 'The octave', 'Two notes are an octave apart when one shakes exactly twice as fast as the other. They sound so alike that they get the same letter name. Western music divides the octave into twelve steps.'),
  N('music', 'The violin', 'A violin has four strings and no frets, so the player must find each note by feel and by ear. The bow is strung with horse hair rubbed with rosin. The sticky hair grips the string and lets it slip hundreds of times a second.'),
  N('music', 'Rhythm', 'Rhythm is the pattern of long and short notes in time. The tempo says how fast the beat goes, counted in beats per minute. A waltz counts three beats in a bar, and most pop songs count four.'),

  N('transport', 'Cars', 'Karl Benz built the first practical automobile in 1885. A petrol car burns fuel in its engine, while an electric car stores its energy in a battery. Seat belts and airbags protect the driver in a crash.'),
  N('transport', 'Bicycles', 'A bicycle turns the push of your legs into motion with pedals, a chain and two wheels. A low gear makes a hill easier and a high gear is faster on flat road. A helmet protects the rider in a crash.'),
  N('transport', 'Trains', 'Steam trains began carrying passengers on a public railway in England in 1825. Steel wheels roll on steel rails with very little friction, so one engine can pull a great weight. The fastest trains today float above the track on magnets.'),
  N('transport', 'Aeroplanes', 'The Wright brothers flew the first powered aeroplane in 1903, and the flight lasted twelve seconds. A wing pushes air down as it moves, and the air pushes the wing up. That upward push is called lift.'),
  N('transport', 'Ships', 'A steel ship floats because its hull pushes aside a weight of water equal to its own. The part under the water is hollow and full of air, so the whole ship is lighter than the water it moves. Too much cargo and it sinks.'),
  N('transport', 'Traffic lights', 'Traffic lights tell drivers when to stop and when to go. Sensors under the road can feel a waiting car and change the signal. When every driver brakes a little too late, a jam can form with no accident at all.'),

  N('animals', 'Cats', 'Cats sleep for more than twelve hours a day. Their whiskers tell them whether a gap is wide enough to pass through. A cat can see in light about six times dimmer than a person needs.'),
  N('animals', 'Dogs', 'Dogs descend from wolves and have lived with people for more than 15,000 years. Their sense of smell is thousands of times keener than ours. A puppy learns best from short lessons and small rewards.'),
  N('animals', 'Honey bees', 'Honey bees live in a colony with one queen. A worker that has found flowers dances to tell the others how far and in which direction to fly. As they feed, bees carry pollen from flower to flower, and the plants can make seeds and fruit.'),
  N('animals', 'Migrating birds', 'Every autumn many birds fly thousands of kilometres to spend the winter where it is warm. They find the way by the Sun, the stars and the magnetic field of the Earth. The Arctic tern flies from one end of the world to the other and back each year.'),
  N('animals', 'Camels', 'The hump of a camel stores fat, not water. A thirsty camel can drink more than 100 litres in a quarter of an hour. Long lashes and nostrils that close keep the desert sand out.'),
  N('animals', 'Spiders', 'Spiders are not insects, because they have eight legs and an insect has six. Most spiders spin silk, and many build a web to catch flies. For its weight, the silk is stronger than steel.'),
].map((n, id) => ({ id, ...n }));

const at = title => { const n = LIBRARY.find(d => d.title === title); if (!n) throw new Error('no note called ' + title); return n.id; };
const Q = (q, ...titles) => ({ q, relevant: titles.map(at) });
// The first title is the note that answers best; the others also help.
export const QUESTIONS = [
  Q('why is the sea salty', 'Salt water'),
  Q('what causes the tides', 'Tides'),
  Q('how do black holes form', 'Black holes'),
  Q('why does bread rise', 'Bread'),
  Q('what makes toast brown', 'Why toast is brown'),
  Q('is chocolate bad for dogs', 'Chocolate'),
  Q('how many bones does an adult have', 'Broken bones'),
  Q('do antibiotics work against a virus', 'Antibiotics'),
  Q('why do we hear thunder', 'Lightning'),
  Q('how does an electric guitar make a signal', 'The guitar'),
  Q('how do birds find their way', 'Migrating birds'),
  Q('what is stored in the hump of a camel', 'Camels'),
  Q('light from stars', 'Telescopes', 'Black holes', 'The Sun'),
  Q('animals that live in the sea', 'Whales', 'The octopus', 'Coral reefs', 'The deep sea'),
  Q('when should I see a doctor', 'Fever', 'The heart', 'Broken bones', 'Antibiotics'),
  Q('steel strings', 'The piano', 'The guitar', 'The violin'),
];

const H = (title, text) => ({ title, text });
export const HANDBOOK = [
  H('Opening hours', 'The Lantern Tool Library is open from Tuesday to Saturday. On weekdays the doors open at 10 in the morning and close at 6 in the evening. On Saturday we close at 4. We are closed on Sunday, on Monday and on public holidays.\n\nThe returns hatch beside the front door is open day and night. Tools left in the hatch are counted as returned at 10 on the next working day. Please do not leave anything with a blade or a battery in the hatch: bring those to the desk.'),
  H('Joining', 'Anyone over 16 who lives in the town can join. Bring a photo card and a letter with your address on it. Membership costs 20 pounds a year, or 10 pounds for students and for people over 65.\n\nYour card arrives in the post within five days. Until then the receipt works as your card. If you lose your card, a new one costs 3 pounds. A member may bring one guest to the workshop, but the guest cannot borrow tools.'),
  H('Borrowing', 'A member can have up to five tools at once. Hand tools go out for two weeks and power tools for one week. The tile cutter, the cement mixer and the long ladder are in high demand, so they go out for three days only.\n\nYou can renew a loan once, on the website or by phone, unless someone else is waiting for the tool. To reserve a tool that is out, ask at the desk. We hold a reserved tool for two days after we call you.'),
  H('Late returns', 'We charge 50 pence a day for each late hand tool and 2 pounds a day for each late power tool. The charge stops at 30 pounds for one tool. After a tool has been late for 30 days we count it as lost and send you a bill for a new one.\n\nWhile you owe more than 10 pounds you cannot borrow anything. If you were ill or had an emergency, tell us: the manager can cancel the charge.'),
  H('Damage and repairs', 'Tools wear out, and we do not charge for normal wear. If a tool breaks while you are using it, stop, unplug it, and bring back all the pieces. Never try to mend a power tool yourself.\n\nTell the desk what happened, even if you think it was your fault. If the damage came from careless use, you pay for the repair, up to 40 pounds. Blunt blades and drill bits are changed free of charge.'),
  H('Safety', 'Before you take a power tool for the first time you must do a short lesson, which is free and lasts 20 minutes. Lessons run every Saturday at 11. Chainsaws need a full training day and a certificate.\n\nWear goggles with anything that throws dust or chips, and ear protection with anything louder than a drill. We lend both for nothing. Do not use an electric tool in the rain or on a wet floor.'),
  H('The workshop', 'The workshop at the back has six benches, a table saw and a 3D printer. Members can book a bench for two hours at a time, and the first booking each week is free. After that a bench costs 4 pounds an hour.\n\nThe 3D printer costs 5 pence for each gram of plastic. Send your file the day before, so that we can check it. Prints that take longer than eight hours run overnight. Clean your bench before you leave.'),
  H('Giving tools', 'We are glad to be given tools that work or that can be mended. We cannot take petrol engines, gas bottles or anything without a safety guard. Bring them to the desk on a Thursday, when our repair volunteers are here.\n\nEvery tool we are given is checked and tested before it is lent. Tools we cannot use are sold at the spring sale in April, and the money pays for new blades and batteries. To volunteer, write your name on the list by the door.'),
].map((d, id) => ({ id, ...d }));

const A = (q, title, answer) => { const d = HANDBOOK.find(x => x.title === title); if (!d || !d.text.includes(answer)) throw new Error('handbook answer missing: ' + answer); return { q, doc: d.id, answer }; };
export const HANDBOOK_QA = [
  A('How much does membership cost?', 'Joining', '20 pounds a year'),
  A('How long can I keep a power tool?', 'Borrowing', 'one week'),
  A('What do you charge for a late power tool?', 'Late returns', '2 pounds a day'),
  A('When does the library close on Saturday?', 'Opening hours', 'at 4'),
  A('What does the 3D printer cost?', 'The workshop', '5 pence for each gram of plastic'),
  A('How many tools can I borrow at once?', 'Borrowing', 'up to five tools'),
  A('Can I put a battery in the returns hatch?', 'Opening hours', 'bring those to the desk'),
  A('How much is a new card?', 'Joining', '3 pounds'),
  A('Who can cancel a late charge?', 'Late returns', 'the manager'),
  A('What do I need before I use a chainsaw?', 'Safety', 'a full training day and a certificate'),
];
