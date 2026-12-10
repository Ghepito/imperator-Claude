// v3.30 : classement d'alliance (vue highscoreAlly) dans l'onglet Classement.
const fs = require('fs'), path = require('path');
const s = fs.readFileSync(process.argv[2], 'utf8');
let ok = 0, ko = 0;
const t = (n, c, x = '') => { if (c) { ok++; console.log('PASS', n); } else { ko++; console.log('FAIL', n, x); } };
const v = (s.match(/@version\s+([0-9.]+)/) || [])[1] || '0', nv = v.split('.').map(Number);
t('version >= 3.30', nv[0] > 3 || (nv[0] === 3 && nv[1] >= 30), v);
const { JSDOM } = require('jsdom');
const w = new JSDOM('<body></body>', { runScripts: 'outside-only' }).window;
w.eval(fs.readFileSync(require.resolve('jquery1'), 'utf8'));
const $ = w.jQuery;
const a = s.indexOf('var HIGHSCORE_TYPES = ['), b = s.indexOf('// fin des classements (v3.29-v3.30)');
function Value(k, d) { this.key = k; this.data = JSON.parse(JSON.stringify(d)); } Value.prototype = { get() { return this.data; }, load() {}, save() {}, saveSoon() {} };
const Utils = { iterateIkariamAjaxResponse: (r, f) => r.forEach((it, i) => f(i, it[0], it[1])) };
const Constants = { IkariamAjaxResponseType: { CHANGE_VIEW: 'changeView', UPDATE_GLOBAL_DATA: 'updateGlobalData' } };
const D = new Function('$', 'Data', 'Utils', 'Constants', 'unsafeWindow', 'View', s.slice(a, b) +
  'return { HIGHSCORE_ALLY_TYPES, parseHighscoreAllyHtml, mergeHighscore, processHighscoreView, getHighscoreData, highscoreCsv, highscoreOffsetFor, highscoreTypesToFetch };')(
  $, { Value }, Utils, Constants, {});
t('14 classements d\'alliance, codes du jeu', D.HIGHSCORE_ALLY_TYPES.length === 14 && D.HIGHSCORE_ALLY_TYPES[1][0] === 'avg_score' && D.HIGHSCORE_ALLY_TYPES[13][0] === 'piracyScore');
t('store alliance séparé', D.getHighscoreData('ally').kind === 'ally' && !D.getHighscoreData().kind);
t('alliance sans relevé : page 1 à 50 demandée', D.highscoreOffsetFor('ally', 'score') === 0 && D.highscoreOffsetFor('player', 'score') === -1);
const C = path.join(__dirname, '..', 'captures');
const cap = fs.existsSync(C) && fs.readdirSync(C).filter(f => f.startsWith('highscoreAlly')).sort().pop();
const mk = (type, rows) => '<select name="highscoreType"><option value="score"' + (type === 'score' ? ' selected' : '') + '>Total des points</option><option value="avg_score"' + (type === 'avg_score' ? ' selected' : '') + '>Moyenne de points</option></select>' +
  '<select name="offset"><option value="0" selected>1 - 50</option></select><table class="table01 highscore ally">' +
  rows.map(r => '<tr class="' + (r[5] ? ' ownally' : 'alt') + '"><td class="place bold">' + r[0] + '</td><td class="name"><div><a class="allyLink" href="?view=allyPage&allyId=' + r[1] + '&oldView=highscore" title="' + r[2] + '(' + r[2].slice(0, 3) + ')"><span class="allyName">' + r[2] + '</span>(' + r[2].slice(0, 3) + ')</a></div></td>' +
    '<td class="score">' + r[3] + '</td><td class="score" title="' + r[4].toLocaleString('fr-FR') + '">x</td><td class="score" title="' + Math.round(r[4] / r[3]).toLocaleString('fr-FR') + '">y</td></tr>').join('') + '</table>';
if (cap) {
  const raw = fs.readFileSync(path.join(C, cap), 'utf8').match(/<template id="imp-capture-raw">([\s\S]*?)<\/template>/)[1];
  const P = D.parseHighscoreAllyHtml(raw);
  t('capture : type « score », 50 alliances, rangs 1 à 50', P.type === 'score' && P.rows.length === 50 && P.rows[0].rank === 1 && P.rows[49].rank === 50);
  t('capture : 14 libellés, heure retirée de la course', Object.keys(P.labels).length === 14 && P.labels.piracyScore === 'Points de course - 22.11.2026', P.labels.piracyScore);
  const me = P.rows.find(r => r.own);
  t('capture : mon alliance = Folie Douces (Folie), 8e, 41 membres, 1 339 824 767 points', me && me.id === '56' && me.name === 'Folie Douces' && me.allyTag === 'Folie' && me.rank === 8 && me.members === 41 && me.score === 1339824767, JSON.stringify(me));
  t('capture : 1re = Night Falcons (FALK), 3,22 G, moyenne 89 507 110', P.rows[0].name === 'Night Falcons' && P.rows[0].allyTag === 'FALK' && P.rows[0].score === 3222255963 && P.rows[0].avg === 89507110);
  t('capture : sigles avec caractères grecs (SPΛR, ΛTEN)', P.rows.some(r => r.allyTag === 'SPΛR') && P.rows.some(r => r.allyTag === 'ΛTEN'));
  const info = D.processHighscoreView(raw, 'ally');
  const st = D.getHighscoreData('ally');
  t('enregistré : Folie + 3 alliances devant + 3 derrière, membres gardés', info.scope === 'ally' && info.own && info.added === 7 && st.series.score['56'][0][3] === 41, JSON.stringify(info));
  t('joueurs non touchés', !Object.keys(D.getHighscoreData().series).length);
} else console.log('(capture du classement d\'alliance absente : partie réelle sautée)');
// Cas synthétique : moyenne de points, page suivante
const st2 = { kind: 'ally', me: null, players: {}, pinned: [], series: {}, pages: {}, labels: {}, ui: {} };
const P2 = D.parseHighscoreAllyHtml(mk('avg_score', [[63, '9', 'Alpha', 10, 5000000, 0], [64, '56', 'Folie Douces', 40, 4000000, 1]]));
t('« Moyenne de points » : la valeur suivie est la moyenne', P2.rows[1].score === 100000 && P2.rows[1].own);
D.mergeHighscore(st2, P2, 29000000);
t('point d\'alliance = [t, rang, points, membres]', st2.series.avg_score['56'][0].join() === '29000000,64,100000,40');
const ally = D.getHighscoreData('ally');
ally.series.score = { [ally.me ? ally.me.id : '56']: [[29000000, 64, 1, 40]] };
if (!ally.me) ally.me = { id: '56' };
t('alliance au 64e rang : page 51-100 demandée', D.highscoreOffsetFor('ally', 'score') === 50);
const csv = D.highscoreCsv({ me: null, players: {}, pinned: [], series: {}, labels: {} }, st2);
t('CSV : ligne d\'alliance avec membres', /;alliance;Moyenne de points;Folie Douces;Fol;64;100000;40;mon alliance/.test(csv), csv);
t('Tout relever : joueurs puis alliances', /highscoreTypesToFetch\(highscoreAllyData\.get\(\), nowMin, HIGHSCORE_ALLY_TYPES\)/.test(s) && /view=highscoreAlly&activeTab=tab_highscoreAlly/.test(s));
t('branché sur la vue highscoreAlly', /view == 'highscoreAlly'\) \{\s*processHighscoreView\(viewHtml, 'ally'\)/.test(s));
// Onglet : portée alliance
const ta = s.indexOf('var __IMP_HS_PALETTE'), tb = s.indexOf('function __impHsInjectCSS()');
const esc = x => String(x).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fmt = n => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
const IkaTools = { EmpireData: { Highscore: { types: sc => sc === 'ally' ? D.HIGHSCORE_ALLY_TYPES : [] } } };
const U = new Function('$', '__impEsc', '__impFmt', 'IkaTools', s.slice(ta, tb) + 'return { __impHsSeries, __impHsUi, __impHsRecap, __impHsMeLabel };')($, esc, fmt, IkaTools);
t('courbe de l\'alliance nommée par son sigle', U.__impHsMeLabel(st2) === 'Fol');
const ui = U.__impHsUi(st2); ui.cats = ['avg_score']; ui.period = 'all';
const S = U.__impHsSeries(st2, ui, 29000010);
t('courbe : mon alliance seule (voisine non épinglée)', S.list.length === 1 && S.list[0].name === 'Fol', JSON.stringify(S.list.map(x => x.name)));
const R = U.__impHsRecap(st2, ui, 29000010, S);
t('récap alliance : 14 lignes, « Devant nous »', (R.match(/class="imp-hs-cat"/g) || []).length === 14 && /Devant nous/.test(R) && /Moyenne de points/.test(R));
console.log(`\n${ok} réussis, ${ko} échoués`); process.exit(ko ? 1 : 0);
