// Names of the eighteen puzzle guides, in catalog order of languages:
// zh-CN, en, es-MX, zh-TW. The guide pages themselves are written by scripts/build-pages.mjs.
import {registerTranslations, locales, translateDOM} from './i18n.mjs';

export const GUIDE_NAMES = {
  water: ['倒水问题', 'Water jug puzzle', 'Acertijo de las jarras de agua', '倒水問題'],
  lights: ['环形关灯', 'Lights out on a ring', 'Apaga las luces en círculo', '環形關燈'],
  coins: ['8 枚硬币称 2 次', '8 coins, 2 weighings', '8 monedas, 2 pesadas', '8 枚硬幣秤 2 次'],
  numbers: ['n² + n + 11 总是质数吗？', 'Is n² + n + 11 always prime?', '¿n² + n + 11 siempre es primo?', 'n² + n + 11 總是質數嗎？'],
  clock: ['时钟步数', 'Clock steps', 'Saltos de reloj', '時鐘步數'],
  tiles: ['残缺棋盘与骨牌', 'Mutilated chessboard', 'El tablero mutilado', '殘缺棋盤與骨牌'],
  sums: ['三角形填数', 'Magic triangle', 'Triángulo mágico', '三角形填數'],
  bridge: ['过桥问题', 'Bridge and torch problem', 'El problema del puente y la antorcha', '過橋問題'],
  takeaway: ['21 颗取石子', '21 stones game', 'El juego de las 21 fichas', '21 顆取石子'],
  path: ['一笔画', 'One-stroke puzzle', 'Dibujo de un solo trazo', '一筆畫'],
  search: ['二分法猜数字', 'Guess the number, 1 to 64', 'Adivina el número del 1 al 64', '二分法猜數字'],
  logic: ['五条线索逻辑题', 'Five-clue logic puzzle', 'Acertijo lógico de cinco pistas', '五條線索邏輯題'],
  probability: ['两颗骰子的概率', 'Two-dice probability', 'Probabilidad con dos dados', '兩顆骰子的機率'],
  sorting: ['排序网络', 'Sorting network', 'Red de ordenamiento', '排序網路'],
  schedule: ['两张工作台排程', 'Two-machine scheduling', 'Cinco tareas, dos estaciones', '兩張工作臺排程'],
  coloring: ['图着色', 'Graph coloring', 'Coloreo de grafos', '圖著色'],
  fractions: ['埃及分数拼 5/6', 'Egyptian fractions: make 5/6', 'Fracciones egipcias: forma 5/6', '埃及分數拼 5/6'],
  reflection: ['拓扑拼接', 'Glue a torus', 'Pega los bordes de un toro', '拓撲拼接']
};
export const GUIDE_COPY = {
  title: ['谜题解说', 'Puzzle guides', 'Guías de los acertijos', '謎題解說'],
  lead: ['18 题的规则、提示和完整解法。先自己试试，再来对答案。', 'Rules, hints and full solutions for all 18 puzzles. Try one first, then compare notes.', 'Reglas, pistas y soluciones completas de los 18 acertijos. Primero inténtalo; luego compara.', '18 題的規則、提示和完整解法。先自己試試，再來對答案。']
};
const byLanguage = values => Object.fromEntries(locales.map((language, index) => [language, values[index]]));
registerTranslations(Object.fromEntries([
  ...Object.entries(GUIDE_NAMES).map(([id, values]) => ['guide.' + id, byLanguage(values)]),
  ...Object.entries(GUIDE_COPY).map(([key, values]) => ['guides.' + key, byLanguage(values)])
]));
if (typeof document !== 'undefined' && document.querySelector?.('.puzzle-guides')) translateDOM(document.querySelector('.puzzle-guides'));
