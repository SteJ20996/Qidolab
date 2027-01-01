export const LABELS = {
  home: 'Think Again!', guides: 'Puzzle guides', play: 'Play this puzzle', playNote: 'Free, no sign-up, no timer.',
  puzzle: 'The puzzle', rules: 'How to play', hints: 'Hints', hint: 'Hint {n}', solution: 'Solution', reveal: 'Show the solution',
  why: 'Why it works', more: 'More puzzles', languages: 'Languages', breadcrumb: 'Breadcrumb', contact: 'Questions or feedback? Email'
};
export const GUIDES = {
  water: {
    name: 'Water Jug Puzzle: Measure 5 Liters with 7 L and 4 L Jugs',
    title: 'Water Jug Puzzle: Measure 5 L with 7 L and 4 L Jugs',
    description: 'Measure exactly 5 liters with unmarked 7-liter and 4-liter jugs. Play the water jug puzzle online, with rules, hints and the 8-step solution.',
    puzzle: ['You have two unmarked jugs. One holds 7 liters, the other holds 4, and you can use as much water as you like. Leave exactly 5 liters in one of them.'],
    rules: ['Fill either jug to the top, or empty it completely.', 'Pour one jug into the other until the first is empty or the second is full.', 'No stopping partway and no judging by eye.'],
    hints: ['Pour a full 7-liter jug into the empty 4-liter jug and exactly 3 liters stay behind. Differences like that are your measuring marks.', 'Empty space measures too. When the large jug already holds 4 liters, it has room for only 3 more.'],
    solution: ['Fill the small jug. (Large 0 L, small 4 L)', 'Pour it into the large jug. (4, 0)', 'Fill the small jug again. (4, 4)', 'Top up the large jug from the small one. Only 3 liters fit, so 1 liter stays behind. (7, 1)', 'Empty the large jug. (0, 1)', 'Pour the 1 liter into the large jug. (1, 0)', 'Fill the small jug. (1, 4)', 'Pour it into the large jug. You have exactly 5 liters. (5, 0)'],
    why: ['The small jug is filled three times and the large jug is emptied once: 3 × 4 − 7 = 5. Eight moves is the shortest possible route.', 'It works because 7 and 4 share no common factor above 1, so every whole number of liters up to 7 can be made. With 8-liter and 4-liter jugs, every amount stays a multiple of 4 and 5 liters is out of reach.']
  },
  lights: {
    name: 'Lights Out on a Ring: Turn Off All Six Lights',
    title: 'Lights Out Puzzle on a Ring of Six Lights',
    description: 'Six lights form a ring and every press flips three of them. Play this Lights Out style puzzle online and see all four 3-press solutions.',
    puzzle: ['Six lights, numbered 1 to 6, form a ring. Lights 2, 4 and 6 start on. Turn every light off.'],
    rules: ['Pressing a light flips that light and its two neighbors: on becomes off, off becomes on.', 'The ring closes, so lights 1 and 6 are neighbors.'],
    hints: ['Press the same light twice and nothing has changed. So each light needs pressing once or not at all.', 'The order of your presses makes no difference. Look for a set of lights, not a sequence.'],
    solution: ['Press light 1. Lights 1 and 4 are now on.', 'Press light 2. Lights 2, 3 and 4 are now on.', 'Press light 3. All six are off.'],
    why: ['The presses 1, 2, 3 are one of four solutions. The others are 3, 4, 5, then 1, 5, 6, and finally 2, 4, 6, which are the three lights that started on.', 'Only the set of pressed lights matters, so there are 64 cases to consider rather than endless sequences. Pressing 1, 2, 4 and 5 together flips every light an even number of times and changes nothing, which is why one solution leads to others.']
  },
  coins: {
    name: '8 Coins, 2 Weighings: Find the Heavier Coin',
    title: '8 Coins Puzzle: Find the Heavy Coin in 2 Weighings',
    description: 'Eight coins look the same and one is heavier. Find it with a balance scale in two weighings. Play online, then read the solution and the reason it works.',
    puzzle: ['Eight coins look identical, but exactly one is heavier. You have a balance scale and two weighings. Identify the heavy coin for certain.'],
    rules: ['Put the same number of coins on each pan, then weigh.', 'The scale only tells you which side is heavier, or that they balance.', 'A lucky guess does not count: the weighings must rule out every other coin.'],
    hints: ['A weighing has three possible results, not two. What do you learn when the pans balance?', 'Weighing 4 against 4 leaves four suspects, and one more weighing cannot separate four. Keep every group to three coins or fewer.'],
    solution: ['Weigh coins 1, 2, 3 against coins 4, 5, 6. Leave 7 and 8 on the table.', 'If one pan is heavier, the coin is among those three. Weigh two of them against each other: the heavier one is it, and if they balance it is the third.', 'If the first weighing balances, the coin is 7 or 8. Weigh them against each other.'],
    why: ['Each weighing splits the suspects three ways, so two weighings can separate up to 3 × 3 = 9 coins. Eight fits, and so would nine.', 'Splitting 3, 3, 2 works because every result leaves at most three suspects, exactly what the last weighing can handle.']
  },
  numbers: {
    name: 'Is n² + n + 11 Always Prime? Find the Counterexample',
    title: 'Is n² + n + 11 Always Prime? Find a Counterexample',
    description: 'The formula n² + n + 11 gives primes for n = 0 to 9. Test it online, find where it breaks, and see why one counterexample is enough.',
    puzzle: ['Someone claims that n² + n + 11 is a prime number for every whole number n starting from 0. Find a value of n that proves them wrong.'],
    rules: ['Enter any whole number from 0 to 10,000 and see the exact result.', 'A prime is greater than 1 and divisible only by 1 and itself.', 'One failure is enough to sink the claim.'],
    hints: ['The first ten values are 11, 13, 17, 23, 31, 41, 53, 67, 83 and 101. All of them are prime, so do not stop too early.', 'Write the formula as n(n + 1) + 11. Which n would make the first part divisible by 11 as well?'],
    solution: ['Try n = 10.', '10² + 10 + 11 = 121 = 11 × 11, which is not prime.', 'The next value fails too: n = 11 gives 143 = 11 × 13.'],
    why: ['Because n² + n = n(n + 1), the whole expression is divisible by 11 whenever n or n + 1 is a multiple of 11. The first time that happens is n = 10.', 'Euler’s famous formula n² + n + 41 behaves the same way: it gives primes for n = 0 to 39 and fails at n = 40, where it equals 41 × 41. Examples can support a claim about all numbers, but only a proof can settle it.']
  },
  clock: {
    name: 'Clock Steps: Which Numbers Can +4 and +6 Reach?',
    title: 'Clock Steps Puzzle: Modular Arithmetic with +4 and +6',
    description: 'Move around a 12-space clock in steps of 4 or 6. Which numbers can you reach from 0? Play online and see the simple rule that decides it.',
    puzzle: ['A ring has 12 spaces numbered 0 to 11. Start at 0 and move clockwise by exactly 4 or 6 spaces at a time. Pick a target and try to land on it. If you cannot, work out why.'],
    rules: ['Every move is +4 or +6, always clockwise.', 'After 11 the count starts again at 0, so 4 spaces on from 10 is 2.', 'Some targets are impossible. Spotting which ones is part of the puzzle.'],
    hints: ['Write down every space you land on. What do the numbers have in common?', 'Passing 12 subtracts an even number. Can that ever turn an even position into an odd one?'],
    solution: ['4 is one +4 move, and 6 is one +6 move.', '8 is 4 + 4, and 10 is 4 + 6.', '2 takes one lap: 4 + 4 + 6 = 14, which is 2 past 12.', 'The odd numbers 1, 3, 5, 7, 9 and 11 can never be reached.'],
    why: ['The steps 4 and 6 and the lap of 12 are all multiples of 2. Starting from 0, every position therefore stays even.', 'The general rule uses the greatest common divisor. Here gcd(4, 6, 12) = 2, so you can reach the multiples of 2 and nothing else. With a step of 5 instead, every space would be reachable.']
  },
  tiles: {
    name: 'Mutilated Chessboard Puzzle: 7 Dominoes on a 4 × 4 Board',
    title: 'Mutilated Chessboard Puzzle on a 4 × 4 Board',
    description: 'Two squares are missing from a 4 × 4 board. Can 7 dominoes cover the rest? Play both versions online and see the coloring proof.',
    puzzle: ['A 4 × 4 board has lost two squares, leaving 14. Each domino covers two squares that share an edge. Can 7 dominoes cover everything that is left?', 'There are two boards to try. One is missing two opposite corners. The other is missing two squares side by side.'],
    rules: ['Place each domino on two empty squares that share an edge.', 'No diagonal dominoes, no overlaps, and nothing over the missing squares.', 'If a board cannot be covered, explain why.'],
    hints: ['Color the board like a chessboard. Which colors does one domino cover?', 'Count the dark and light squares that remain on each board before placing anything.'],
    solution: ['Missing two neighbors in the top row: put one domino on the two squares left in that row.', 'Each of the other three rows takes two horizontal dominoes. That makes 7 in total and covers the board.', 'Missing two opposite corners: it is impossible, however you arrange the dominoes.'],
    why: ['Every domino covers one dark and one light square, so 7 dominoes need 7 of each. Opposite corners have the same color, and removing them leaves 8 of one color and 6 of the other.', 'The same argument settles the full 8 × 8 version, known as the mutilated chessboard problem. Equal counts alone do not guarantee a tiling, which is why the second board still needs an actual arrangement.']
  },
  sums: {
    name: 'Magic Triangle Puzzle: Place 1 to 6 with Equal Sides',
    title: 'Magic Triangle Puzzle 1 to 6: Equal Side Sums',
    description: 'Place the numbers 1 to 6 on a triangle so all three sides add up to 9, 10, 11 or 12. Play online and see a solution for every total.',
    puzzle: ['A triangle has a spot at each corner and one in the middle of each side. Use each number from 1 to 6 once so the three numbers on every side add up to the same total: 9, 10, 11 or 12.'],
    rules: ['Swap any two numbers to change the arrangement.', 'Choose a target total. All three sides must match it.'],
    hints: ['Each corner belongs to two sides, so corner numbers count twice.', 'For a total of 10, the three corners must add up to 9. Which three numbers could they be?'],
    solution: ['Total 9: corners 1, 2, 3. Put 6 between 1 and 2, 4 between 2 and 3, and 5 between 1 and 3.', 'Total 10: corners 1, 3, 5. The sides are 1 + 6 + 3, then 3 + 2 + 5, then 1 + 4 + 5.', 'Total 11: corners 2, 4, 6. Put 5 between 2 and 4, 1 between 4 and 6, and 3 between 2 and 6.', 'Total 12: corners 4, 5, 6. Put 3 between 4 and 5, 1 between 5 and 6, and 2 between 4 and 6.'],
    why: ['The numbers 1 to 6 add up to 21. Adding the three sides counts the corners twice, so 3 × side total = 21 + corner total.', 'The corners add up to at least 6 and at most 15, so the side total must lie between 9 and 12. Each of those four totals can be reached.']
  },
  bridge: {
    name: 'Bridge and Torch Problem: 4 People, 17 Minutes',
    title: 'Bridge and Torch Problem: Cross in 17 Minutes',
    description: 'Four people take 1, 2, 5 and 10 minutes to cross a bridge with one lamp. Get everyone over in 17 minutes. Play online, with hints and the solution.',
    puzzle: ['Four people need to cross a bridge at night. Alone they take 1, 2, 5 and 10 minutes. The bridge holds two people at most, and they share one lamp that must go with every crossing. Get everyone across in 17 minutes or less.'],
    rules: ['One or two people cross at a time, always carrying the lamp.', 'A pair walks at the slower person’s pace.', 'Someone has to bring the lamp back, and that time counts.'],
    hints: ['Using the fastest person as the escort every time takes 19 minutes. Where do the two lost minutes go?', 'The 5-minute and 10-minute walkers are both expensive. What if they crossed together?'],
    solution: ['1 and 2 cross. (2 minutes)', '1 brings the lamp back. (3 minutes so far)', '5 and 10 cross together. (13 minutes)', '2 brings the lamp back. (15 minutes)', '1 and 2 cross again. (17 minutes)'],
    why: ['The total is 2 + 1 + 10 + 2 + 2 = 17. Sending 5 and 10 together means the 5 minutes are never paid separately.', 'The trick is to have someone fast waiting on the far side to return the lamp. That is why 1 and 2 go first. An exhaustive search of every possible plan confirms that nothing beats 17.']
  },
  takeaway: {
    name: '21 Stones Game: How to Win Every Time',
    title: '21 Stones Game (Nim): The Winning Strategy',
    description: 'Take 1, 2 or 3 stones from a pile of 21. Whoever takes the last one wins. Play against a perfect opponent online and learn the winning strategy.',
    puzzle: ['There are 21 stones on the table and you go first. You and the computer take turns removing 1, 2 or 3. Whoever takes the last stone wins. Can you beat an opponent that never makes a mistake?'],
    rules: ['Take 1, 2 or 3 stones on your turn. You cannot pass.', 'Whoever takes the last stone wins.'],
    hints: ['Work backwards. If 4 stones are left and it is the computer’s turn, who wins?', 'If 4 is a bad number to face, what about 8 and 12?'],
    solution: ['Take 1 stone, leaving 20.', 'After that, answer every move so the two of you remove 4 together: reply to 1 with 3, to 2 with 2, and to 3 with 1.', 'The pile goes 20, 16, 12, 8, 4, 0, and you take the last stone.'],
    why: ['From a multiple of 4, any move of 1, 2 or 3 can be completed to 4. A player facing a multiple of 4 is always one step behind.', 'This is a simple form of the game Nim. If you may take up to m stones, hand over multiples of m + 1. Starting with 20 stones instead, the player who goes second would win.']
  },
  path: {
    name: 'One-Stroke Puzzle: Follow 7 Arrows Without Repeating',
    title: 'One-Stroke Puzzle: Trace 7 Arrows in One Path',
    description: 'Follow all 7 arrows between 5 points in one continuous path, using each arrow once. Play online and learn how to find the starting point.',
    puzzle: ['Five points, A to E, are joined by 7 arrows: A→B, B→C, C→A, A→D, D→C, C→E and E→D. Walk along all seven in one continuous path, using each arrow exactly once.'],
    rules: ['Start at any point and always follow the direction of the arrow.', 'You may pass through a point more than once, but never reuse an arrow.'],
    hints: ['Count the arrows leaving and entering each point. Which points are out of balance?', 'A point with one extra arrow going out is a good place to start.'],
    solution: ['Start at A, which has two arrows out and one in.', 'Follow A → B → C → A → D → C → E → D.', 'You finish at D, which has one arrow out and two in.'],
    why: ['Each time you pass through a point you use one arrow in and one arrow out, so every point in the middle of the path must balance. Only the start may have an extra arrow out, and only the finish an extra arrow in. That forces A first and D last.', 'Mathematicians call this an Eulerian path, after Leonhard Euler and his study of the seven bridges of Königsberg. This puzzle has three complete paths, and all of them run from A to D.']
  },
  search: {
    name: 'Guess the Number from 1 to 64 in 6 Questions',
    title: 'Guess the Number 1 to 64: Binary Search in 6 Steps',
    description: 'A number from 1 to 64 is hidden. Find it by asking only “Is it greater than this?” Play online and see why six questions are always enough.',
    puzzle: ['A whole number is hidden between 1 and 64. The only question you may ask is “Is it greater than this number?” Narrow it down to a single possibility.'],
    rules: ['Enter a number inside the current range.', 'The answer is “greater” or “not greater”. It never tells you that you hit it.', 'You are finished when one number is left.'],
    hints: ['Asking about 10 is a gamble: a “no” helps a lot, a “yes” hardly at all. Which question helps equally either way?', 'Cut the range in half every time.'],
    solution: ['Ask whether the number is greater than 32. Either answer leaves 32 numbers.', 'Keep asking about the middle of what is left.', 'The range shrinks 64 → 32 → 16 → 8 → 4 → 2 → 1, so the sixth answer leaves one number.'],
    why: ['Six yes-or-no answers can tell apart at most 2⁶ = 64 cases, so no method can promise to do it in five.', 'This is binary search, the same idea computers use to look things up in a sorted list. Numbers from 1 to 100 need 7 questions, and a million numbers need only 20.']
  },
  logic: {
    name: 'Five-Clue Logic Puzzle: Put the Objects in Order',
    title: 'Logic Puzzle: Order 5 Objects with 5 Clues',
    description: 'Place a shell, leaf, feather, stone and lens in order using five clues. Play this short logic puzzle online, with hints and the full reasoning.',
    puzzle: ['A shell, a leaf, a feather, a stone and a lens stand in a row of five positions. Use these clues to work out the order:', 'The shell is immediately left of the leaf. The feather is somewhere left of the lens. The stone is at neither end. Exactly one object is between the feather and the shell. The leaf is somewhere left of the stone.'],
    rules: ['Each object takes one position, numbered 1 to 5 from the left.', '“Immediately left” means side by side. “Left of” only means a smaller number.', 'All five clues must hold at once.'],
    hints: ['The shell and leaf move as one block. How many places can the block go?', 'The stone must be right of the leaf and not at the end. That leaves little room.'],
    solution: ['Shell in 1, leaf in 2: the feather is two away from the shell, so it goes in 3.', 'The stone is right of the leaf but not at the end, so it takes 4.', 'The lens takes 5, to the right of the feather. The order is shell, leaf, feather, stone, lens.'],
    why: ['It is the only answer. With the shell in 2, the feather takes 4 and the lens 5, which pushes the stone to an end. With the shell in 3 or 4, no inner position is left to the right of the leaf for the stone.', 'Checking the most restrictive clue first, here the joined pair, leaves only four cases instead of 120 possible orders.']
  },
  probability: {
    name: 'Two Four-Sided Dice: Sum of at Least 6, or a Double?',
    title: 'Two-Dice Probability Puzzle: Sum of 6+ or a Double',
    description: 'Roll two four-sided dice. What is the probability that the sum is at least 6 or both faces match? Count it on a grid online and see the answer.',
    puzzle: ['Roll two fair four-sided dice, each numbered 1 to 4. What is the exact probability that the sum is at least 6, or that the two faces match?'],
    rules: ['Each cell of a 4 × 4 grid is one result: first die, then second die.', 'Select every cell that fits, then enter the probability as a fraction.', '“Or” includes results that meet both conditions, but each cell counts once.'],
    hints: ['(2, 4) and (4, 2) are different results. All 16 cells are equally likely.', 'Mark the sums of 6 or more first, then add only the doubles you have not marked yet.'],
    solution: ['Sums of at least 6: (2, 4), (3, 3), (3, 4), (4, 2), (4, 3) and (4, 4). That is 6 cells.', 'Doubles: (1, 1), (2, 2), (3, 3) and (4, 4). That is 4 cells, and 2 of them are already counted.', 'The total is 6 + 4 − 2 = 8 cells out of 16, so the probability is 8/16 = 1/2.'],
    why: ['Adding the two groups counts (3, 3) and (4, 4) twice, so the overlap comes off once. This is the inclusion–exclusion rule: P(A or B) = P(A) + P(B) − P(A and B).', 'The answer comes from counting equally likely results, so it is exact. Rolling real dice would only approach it.']
  },
  sorting: {
    name: 'Sorting Network Puzzle: Sort 4 Numbers in 5 Comparisons',
    title: 'Sorting Network Puzzle: 4 Numbers, 5 Comparisons',
    description: 'Design five fixed comparisons that sort any four numbers. Build and test your sorting network online, then see the solution and why four is too few.',
    puzzle: ['Four lines carry one number each. Plan at most five comparisons that will sort any four numbers from top to bottom, smallest first. The plan is fixed in advance and cannot depend on the numbers.'],
    rules: ['A comparison looks at two lines, puts the smaller number on the upper one and the larger on the lower one.', 'The other two lines stay as they are.', 'Your plan must work for every possible input.'],
    hints: ['Start with two separate pairs: 1–2 and 3–4. What do you know now?', 'After that, one comparison finds the smallest number of all and another finds the largest.'],
    solution: ['Compare 1–2 and 3–4. The smaller of each pair is now on lines 1 and 3.', 'Compare 1–3. The smallest number of all is on line 1.', 'Compare 2–4. The largest is on line 4.', 'Compare 2–3 to put the middle two in order. The full plan is 1–2, 3–4, 1–3, 2–4, 2–3.'],
    why: ['Four numbers can arrive in 24 orders. Four comparisons have at most 2⁴ = 16 combinations of outcomes, too few to tell all 24 apart, so five is the minimum.', 'To check a plan you only need to test zeros and ones: if it sorts all 16 such inputs, it sorts any numbers. This is known as the zero–one principle. Sorting networks are used in hardware and graphics chips because every step is known in advance.']
  },
  schedule: {
    name: 'Scheduling Puzzle: Five Tasks on Two Workstations',
    title: 'Scheduling Puzzle: 5 Tasks, 2 Machines, Least Time',
    description: 'Five tasks, two workstations, and some tasks must wait for others. Find the shortest schedule online and learn what a critical path is.',
    puzzle: ['Two workstations share five tasks. A takes 3 units of time, B takes 2, C takes 2 and must wait for A, D takes 4 and must wait for A, and E takes 3 and must wait for both B and C. How soon can everything be finished?'],
    rules: ['Each workstation does one task at a time, without pausing.', 'A task may start only when everything it waits for is finished.', 'Both workstations can work at the same time.'],
    hints: ['There are 14 units of work, so two workstations need at least 7. Is 7 really possible?', 'Follow the chain from A to C to E. Those three can never overlap.'],
    solution: ['Workstation 1 does A from 0 to 3, then D from 3 to 7.', 'Workstation 2 does B from 0 to 2, waits, then does C from 3 to 5 and E from 5 to 8.', 'Everything is finished at time 8.'],
    why: ['The chain A, C, E takes 3 + 2 + 3 = 8 units however many workstations you have. Since 8 can be reached, it is the best possible.', 'Project planners call that longest chain the critical path. To finish sooner you have to shorten something on it. Extra help anywhere else changes nothing.']
  },
  coloring: {
    name: 'Graph Coloring Puzzle: How Many Colors Does a Wheel Need?',
    title: 'Graph Coloring Puzzle: Color a Wheel of 6 Points',
    description: 'Color six points so that no two joined points match. Play this graph coloring puzzle online and see why the wheel needs exactly four colors.',
    puzzle: ['Points A to E form a ring, and F in the middle is joined to all five. Color all six points so that no two joined points share a color. What is the smallest number of colors that works?'],
    rules: ['Points joined directly by a line must have different colors.', 'Points that are not joined may share a color.'],
    hints: ['Try the ring first. Can two alternating colors take you all the way around five points?', 'F touches every point on the ring. Can it reuse any of their colors?'],
    solution: ['Color the ring: A is 1, B is 2, C is 1, D is 2.', 'E sits between D and A, so it needs a third color.', 'F touches all of them, so it needs a fourth. The answer is 4 colors.'],
    why: ['Alternating two colors only works around a ring with an even number of points. Five is odd, so the ring alone needs three, and the center always needs one more.', 'The same reasoning solves practical clashes, such as exam timetables where subjects with shared students cannot take the same slot. The four color theorem says that any flat map can be colored with four colors. This wheel shows that three are not always enough.']
  },
  fractions: {
    name: 'Egyptian Fractions Puzzle: Make 5/6 from Three Pieces',
    title: 'Egyptian Fractions Puzzle: Make 5/6 from 3 Fractions',
    description: 'Choose three different unit fractions, from 1/2 to 1/12, that add up to exactly 5/6. Play online and see why there is only one answer.',
    puzzle: ['You have the fractions 1/2, 1/3, 1/4 and so on down to 1/12, one of each. Choose exactly three that add up to 5/6.'],
    rules: ['Use exactly three different fractions.', 'The sum must be exactly 5/6, not just close to it.'],
    hints: ['1/2 + 1/3 is already 5/6, but that is only two pieces. Could you split one of them?', 'Write everything in twelfths. 5/6 is 10/12.'],
    solution: ['Start from 1/2 + 1/3 = 5/6.', 'Split 1/3 into two different unit fractions: 1/3 = 1/4 + 1/12.', 'The answer is 1/2 + 1/4 + 1/12. In twelfths: 6/12 + 3/12 + 1/12 = 10/12 = 5/6.'],
    why: ['The answer must include 1/2, because the three largest fractions without it, 1/3 + 1/4 + 1/5, only reach 47/60, and 5/6 is 50/60. The other two must then make 1/3, and 1/4 + 1/12 is the only pair of different fractions in the set that does.', 'Sums of different unit fractions are called Egyptian fractions, because scribes in ancient Egypt wrote fractions this way.']
  },
  reflection: {
    name: 'Topology Puzzle: Glue the Edges, Count the Handles',
    title: 'Topology Puzzle: Glue a Square into a Torus',
    description: 'Glue matching edges of a square or an octagon and work out which surface you get. Play online and learn to spot a torus by counting V − E + F.',
    puzzle: ['Take a flexible sheet with lettered arrows along its edges. Glue each pair of matching letters together, tail to tail and head to head. Which corners become the same point, and how many handles does the closed surface have?', 'There are three sheets: a square and two octagons.'],
    rules: ['You may bend and stretch the sheet, but not cut or puncture it.', 'First group the corners that meet at one point.', 'Then choose the number of handles. A ball has 0 and a donut has 1.'],
    hints: ['Follow one corner at a time. Each glued edge tells you which other corner it meets.', 'After gluing, each pair of edges counts as one edge, and the whole sheet counts as one face.'],
    solution: ['Square: all 4 corners become one point, and 2 edges remain. 1 − 2 + 1 = 0, so there is one handle: a donut.', 'First octagon: the corners become 3 points, and 4 edges remain. 3 − 4 + 1 = 0, again one handle.', 'Second octagon: all 8 corners become one point, and 4 edges remain. 1 − 4 + 1 = −2, so there are two handles.'],
    why: ['For closed surfaces like these, points minus edges plus faces always equals 2 − 2g, where g is the number of handles. This number is called the Euler characteristic.', 'Both octagons have eight sides, yet they make different surfaces. The order of the letters decides the result, not the shape of the sheet.']
  }
};
