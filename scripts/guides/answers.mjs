// The solution each guide prints, kept as data so tests can replay it through the
// game's own engines. `shown` must appear in the guide text in every language.
export const ANSWERS = {
  water: {states: [[0, 4], [4, 0], [4, 4], [7, 1], [0, 1], [1, 0], [1, 4], [5, 0]], actions: ['fill1', 'pour10', 'fill1', 'pour10', 'empty0', 'pour10', 'fill1', 'pour10'], shown: ['3 × 4 − 7 = 5']},
  lights: {presses: [1, 2, 3], others: [[3, 4, 5], [1, 5, 6], [2, 4, 6]], shown: ['1, 2, 3', '3, 4, 5', '1, 5, 6', '2, 4, 6']},
  coins: {first: [[1, 2, 3], [4, 5, 6]], shown: ['3 × 3 = 9']},
  numbers: {n: 10, factors: [11, 11], shown: ['121 = 11 × 11', '143 = 11 × 13']},
  clock: {routes: {2: [4, 4, 6], 4: [4], 6: [6], 8: [4, 4], 10: [4, 6]}, shown: ['4 + 4 + 6 = 14']},
  tiles: {possible: [[2, 3], [4, 5], [6, 7], [8, 9], [10, 11], [12, 13], [14, 15]], shown: ['7']},
  sums: {solutions: {9: [1, 2, 3], 10: [1, 3, 5], 11: [2, 4, 6], 12: [4, 5, 6]}, shown: ['1 + 6 + 3', '3 + 2 + 5', '1 + 4 + 5']},
  bridge: {moves: [[1, 2], [1], [5, 10], [2], [1, 2]], shown: ['2 + 1 + 10 + 2 + 2 = 17']},
  takeaway: {first: 1, shown: ['20']},
  path: {route: 'ABCADCED', shown: ['A → B → C → A → D → C → E → D']},
  search: {questions: 6, shown: ['64 → 32 → 16 → 8 → 4 → 2 → 1']},
  logic: {order: ['shell', 'leaf', 'feather', 'stone', 'lens'], shown: []},
  probability: {favorable: 8, total: 16, shown: ['6 + 4 − 2 = 8', '8/16 = 1/2']},
  sorting: {network: [[1, 2], [3, 4], [1, 3], [2, 4], [2, 3]], shown: ['1–2, 3–4, 1–3, 2–4, 2–3']},
  schedule: {plan: {A: [1, 0], D: [1, 3], B: [2, 0], C: [2, 3], E: [2, 5]}, finish: 8, shown: ['3 + 2 + 3 = 8']},
  coloring: {colors: {A: 1, B: 2, C: 1, D: 2, E: 3, F: 4}, shown: ['4']},
  fractions: {denominators: [2, 4, 12], shown: ['1/2 + 1/4 + 1/12', '6/12 + 3/12 + 1/12 = 10/12 = 5/6']},
  reflection: {handles: [1, 1, 2], shown: ['1 − 2 + 1 = 0', '3 − 4 + 1 = 0', '1 − 4 + 1 = −2']}
};
