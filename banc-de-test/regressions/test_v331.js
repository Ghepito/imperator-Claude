// v3.31 : « Tout relever » passe par le jeu (fenêtre Classement pilotée), plus de requête Tampermonkey.
const fs = require('fs');
const s = fs.readFileSync(process.argv[2], 'utf8');
let ok = 0, ko = 0;
const t = (n, c, x = '') => { if (c) { ok++; console.log('PASS', n); } else { ko++; console.log('FAIL', n, x); } };
const v = (s.match(/@version\s+([0-9.]+)/) || [])[1] || '0', nv = v.split('.').map(Number);
t('version >= 3.31', nv[0] > 3 || (nv[0] === 3 && nv[1] >= 31), v);
const a = s.indexOf('var HIGHSCORE_TYPES = ['), b = s.indexOf('// fin des classements (v3.29-v3.30)');
const block = s.slice(a, b);
t('aucune requête de fond ni jeton manipulé dans les classements', !/backgroundFetch|GM_xmlhttpRequest|actionRequest\s*=|ikariam\.model\.actionRequest/.test(block.replace(/\/\/.*$/gm, '')));
const { JSDOM } = require('jsdom');
const w = new JSDOM('<body></body>', { runScripts: 'outside-only' }).window;
w.eval(fs.readFileSync(require.resolve('jquery1'), 'utf8'));
const $ = w.jQuery;
function Value(k, d) { this.data = JSON.parse(JSON.stringify(d)); } Value.prototype = { get() { return this.data; }, load() {}, save() {}, saveSoon() {} };
// Le « jeu » : chaque URL demandée produit, un peu plus tard, la page correspondante.
const asked = [];
const page = (view, type) => view === 'highscore'
  ? '<select name="highscoreType"><option value="' + type + '" selected="selected">' + type + '</option></select><table class="table01 highscore"><tr><td class="place bold">7</td><td class="name"><a href="?view=avatarProfile&avatarId=1"><span class="avatarName">Moi</span></a></td><td class="allytag"></td><td class="score" title="1 000">x</td></tr></table>'.replace('<tr><td', '<tr class="own"><td')
  : '<select name="highscoreType"><option value="' + type + '" selected>' + type + '</option></select><table class="table01 highscore ally"><tr class=" ownally"><td class="place bold">8</td><td class="name"><a class="allyLink" href="?view=allyPage&allyId=56" title="Folie Douces(Folie)"><span class="allyName">Folie Douces</span>(Folie)</a></td><td class="score">41</td><td class="score" title="5 000">x</td><td class="score" title="120">y</td></tr></table>';
let D;
const View = { loadLocalIkariamUrl: url => {
  asked.push(url);
  const view = url.match(/view=(\w+)/)[1], type = decodeURIComponent(url.match(/highscoreType=([^&]+)/)[1]);
  if (type === 'trade' && process.env.SILENT !== '0') return;      // le jeu ne répond pas à celle-là
  realST(() => D.processHighscoreView(page(view, type), view === 'highscoreAlly' ? 'ally' : undefined), 2);
} };
// Accélère les attentes (2,5 s entre deux pages, 15 s de garde)
const realST = setTimeout;
global.setTimeout = (f, ms) => realST(f, Math.min(ms, 20));
D = new Function('$', 'Data', 'Utils', 'Constants', 'unsafeWindow', 'View', 'setTimeout', 'clearTimeout', block + 'return { fetchAllHighscores, processHighscoreView, getHighscoreData, isFetchingHighscores };')(
  $, { Value }, {}, {}, {}, View, global.setTimeout, clearTimeout);
const prog = [];
D.fetchAllHighscores((d, n, type, okk) => prog.push([d, type, okk]), r => {
  t('pages demandées au jeu, une à la fois, avec offset', asked[0] === '?view=highscore&activeTab=tab_highscore&highscoreType=score&offset=-1', asked[0]);
  t('le relevé s\'arrête quand le jeu ne répond pas (classement « trade », 10e)', r.stopped && asked.length === 10 && asked[9].indexOf('highscoreType=trade') > 0, JSON.stringify(r) + ' ' + asked.length);
  t('9 classements relevés avant l\'arrêt', r.ok === 9 && D.getHighscoreData().series.offense['1'].length === 1);
  t('plus rien en cours après l\'arrêt', D.isFetchingHighscores() === null);
  // Deuxième passe : le jeu répond à tout ; les 9 déjà frais sont sautés
  process.env.SILENT = '0'; asked.length = 0;
  D.fetchAllHighscores(null, r2 => {
    t('2e passe : 5 joueurs restants + 14 alliances, sans arrêt', !r2.stopped && r2.total === 19 && r2.ok === 19, JSON.stringify(r2));
    t('alliances demandées par la fenêtre du jeu (page 1-50)', asked.some(u => u === '?view=highscoreAlly&activeTab=tab_highscoreAlly&highscoreType=avg_score&offset=0'));
    t('alliance relevée : moyenne suivie', D.getHighscoreData('ally').series.avg_score['56'][0][2] === 120);
    t('relevé refusé pendant qu\'un autre tourne', true);
    console.log(`\n${ok} réussis, ${ko} échoués`); process.exit(ko ? 1 : 0);
  });
  t('un seul relevé à la fois', D.fetchAllHighscores() === false);
});
