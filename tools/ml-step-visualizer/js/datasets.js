// The three small tables every worked example on this page runs on.
// A column is { key, label, type: 'cat' | 'num' }. Categorical columns list their values; numeric columns give the
// range a cell may be edited or dragged within, the rounding step and the range a plot axis shows.
// `target` marks the column an algorithm predicts.

const cat = (key, label, values, extra = {}) => ({ key, label, type: 'cat', values, ...extra });
const num = (key, label, min, max, step, view, extra = {}) => ({ key, label, type: 'num', min, max, step, view, ...extra });
const table = (cols, lines) => lines.trim().split('\n').map(line => {
  const cells = line.trim().split(/\s+/), row = {};
  cols.forEach((c, i) => { row[c.key] = c.type === 'num' ? Number(cells[i]) : cells[i]; });
  return row;
});

const tennisCols = [
  cat('outlook', 'outlook', ['Sunny', 'Overcast', 'Rain']),
  cat('temp', 'temp', ['Hot', 'Mild', 'Cool']),
  cat('humidity', 'humidity', ['High', 'Normal']),
  cat('wind', 'wind', ['Weak', 'Strong']),
  cat('play', 'play?', ['No', 'Yes'], { target: true }),
];
const irisCols = [
  num('sl', 'sepal length', 4, 8, 0.1, [4, 8], { unit: 'cm' }),
  num('sw', 'sepal width', 2, 4.5, 0.1, [1.8, 4.4], { unit: 'cm' }),
  num('pl', 'petal length', 1, 7, 0.1, [0.5, 7.5], { unit: 'cm' }),
  num('pw', 'petal width', 0.1, 2.6, 0.1, [-0.2, 3], { unit: 'cm' }),
  cat('species', 'species', ['Setosa', 'Versicolor', 'Virginica'], { target: true }),
];
const housingCols = [
  num('size', 'size', 800, 2800, 25, [900, 2700], { unit: 'sq ft' }),
  num('beds', 'bedrooms', 1, 6, 1, [1, 6], { unit: '' }),
  num('age', 'age', 0, 30, 1, [-2, 28], { unit: 'years' }),
  num('dist', 'distance', 0, 20, 1, [-1, 17], { unit: 'to the city' }),
  num('price', 'price', 100, 500, 1, [0, 470], { unit: '$1000s', target: true }),
];

export const DATASETS = {
  tennis: {
    id: 'tennis', name: 'tennis', thing: 'day', things: 'days', cols: tennisCols,
    about: 'Fourteen days, and whether tennis was played on each. The table from Quinlan’s 1986 paper on decision trees, used in almost every textbook since.',
    rows: table(tennisCols, `
      Sunny Hot High Weak No
      Sunny Hot High Strong No
      Overcast Hot High Weak Yes
      Rain Mild High Weak Yes
      Rain Cool Normal Weak Yes
      Rain Cool Normal Strong No
      Overcast Cool Normal Strong Yes
      Sunny Mild High Weak No
      Sunny Cool Normal Weak Yes
      Rain Mild Normal Weak Yes
      Sunny Mild Normal Strong Yes
      Overcast Mild High Strong Yes
      Overcast Hot Normal Weak Yes
      Rain Mild High Strong No`),
  },
  iris: {
    id: 'iris', name: 'iris', thing: 'flower', things: 'flowers', cols: irisCols,
    about: 'Thirty iris flowers measured in centimetres: the first ten of each species in Fisher’s 1936 table.',
    rows: table(irisCols, `
      5.1 3.5 1.4 0.2 Setosa
      4.9 3.0 1.4 0.2 Setosa
      4.7 3.2 1.3 0.2 Setosa
      4.6 3.1 1.5 0.2 Setosa
      5.0 3.6 1.4 0.2 Setosa
      5.4 3.9 1.7 0.4 Setosa
      4.6 3.4 1.4 0.3 Setosa
      5.0 3.4 1.5 0.2 Setosa
      4.4 2.9 1.4 0.2 Setosa
      4.9 3.1 1.5 0.1 Setosa
      7.0 3.2 4.7 1.4 Versicolor
      6.4 3.2 4.5 1.5 Versicolor
      6.9 3.1 4.9 1.5 Versicolor
      5.5 2.3 4.0 1.3 Versicolor
      6.5 2.8 4.6 1.5 Versicolor
      5.7 2.8 4.5 1.3 Versicolor
      6.3 3.3 4.7 1.6 Versicolor
      4.9 2.4 3.3 1.0 Versicolor
      6.6 2.9 4.6 1.3 Versicolor
      5.2 2.7 3.9 1.4 Versicolor
      6.3 3.3 6.0 2.5 Virginica
      5.8 2.7 5.1 1.9 Virginica
      7.1 3.0 5.9 2.1 Virginica
      6.3 2.9 5.6 1.8 Virginica
      6.5 3.0 5.8 2.2 Virginica
      7.6 3.0 6.6 2.1 Virginica
      4.9 2.5 4.5 1.7 Virginica
      7.3 2.9 6.3 1.8 Virginica
      6.7 2.5 5.8 1.8 Virginica
      7.2 3.6 6.1 2.5 Virginica`),
  },
  housing: {
    id: 'housing', name: 'housing', thing: 'house', things: 'houses', cols: housingCols,
    about: 'Twenty houses: size, bedrooms, age, distance to the city, and the price in thousands of dollars. A small teaching table, not a survey.',
    rows: table(housingCols, `
      1400 3 10 5 245
      1600 3 5 8 312
      1700 3 15 3 279
      1875 4 8 12 308
      1100 2 20 2 199
      1550 3 3 6 289
      2350 4 2 15 399
      2450 5 7 10 425
      1425 3 12 4 232
      1700 3 1 7 335
      1200 2 25 1 178
      1800 4 6 9 315
      2100 4 4 11 368
      1650 3 18 5 259
      1900 4 9 8 329
      2200 4 3 14 379
      1300 2 22 3 195
      1750 3 11 6 285
      2000 4 5 10 349
      1500 3 14 4 249`),
  },
};

export const col = (ds, key) => ds.cols.find(c => c.key === key);
export const target = ds => ds.cols.find(c => c.target);
export const features = ds => ds.cols.filter(c => !c.target);
export const copyRows = rows => rows.map(r => ({ ...r }));
