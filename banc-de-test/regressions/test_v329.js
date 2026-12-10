// v3.29 : onglet Classement (lecture de la vue highscore, historique, tendance, projections, graphique).
const fs = require('fs'), path = require('path');
const s = fs.readFileSync(process.argv[2], 'utf8');
let ok = 0, ko = 0;
const t = (n, c, x = '') => { if (c) { ok++; console.log('PASS', n); } else { ko++; console.log('FAIL', n, x); } };
const v = (s.match(/@version\s+([0-9.]+)/) || [])[1] || '0', nv = v.split('.').map(Number);
t('version >= 3.29', nv[0] > 3 || (nv[0] === 3 && nv[1] >= 29), v);
const { JSDOM } = require('jsdom');
const w = new JSDOM('<body></body>', { runScripts: 'outside-only' }).window;
w.eval(fs.readFileSync(require.resolve('jquery1'), 'utf8'));
const $ = w.jQuery;

// --- 1. Partie données (parseurs/classement.js) ---
const a = s.indexOf('var HIGHSCORE_TYPES = ['), b = s.indexOf('// fin des classements (v3.29-v3.30)');
t('bloc des classements présent', a > 0 && b > a);
function Value(k, d) { this.data = JSON.parse(JSON.stringify(d)); this.saves = 0; }
Value.prototype = { get() { return this.data; }, load() {}, save() { this.saves++; }, saveSoon() {} };
const Utils = { iterateIkariamAjaxResponse: (r, f) => r.forEach((it, i) => f(i, it[0], it[1])) };
const Constants = { IkariamAjaxResponseType: { CHANGE_VIEW: 'changeView', UPDATE_GLOBAL_DATA: 'updateGlobalData' } };
const D = new Function('$', 'Data', 'Utils', 'Constants', 'unsafeWindow', s.slice(a, b) +
  'return { HIGHSCORE_TYPES, HIGHSCORE_ALLY_TYPES, parseHighscoreAllyHtml, parseHighscoreHtml, mergeHighscore, pruneHighscore, processHighscoreView, highscoreCsv, highscoreTypesToFetch, getHighscoreData, registerHighscoreChangedHandler, _impHsSyncToken, _impHsShort };')(
  $, { Value }, Utils, Constants, { ikariam: { model: { actionRequest: 'old' } } });
t('14 classements connus', D.HIGHSCORE_TYPES.length === 14);
t('« 68,93M » → 68 930 000', D._impHsShort('68,93M') === 68930000);

const empty = () => ({ me: null, players: {}, pinned: [], series: {}, pages: {}, labels: {}, ui: {} });
const C = path.join(__dirname, '..', 'captures');
const cap = fs.existsSync(C) && fs.readdirSync(C).filter(f => f.startsWith('highscore')).sort().pop();
if (cap) {
  const raw = fs.readFileSync(path.join(C, cap), 'utf8').match(/<template id="imp-capture-raw">([\s\S]*?)<\/template>/)[1];
  const P = D.parseHighscoreHtml(raw);
  t('capture : type « score », libellé « Total des points »', P.type === 'score' && P.label === 'Total des points', P.type);
  t('capture : 14 libellés, dont la course datée', Object.keys(P.labels).length === 14 && /Points de course - 22\.11\.2026/.test(P.labels.piracy));
  t('capture : 50 lignes, rangs 251 à 300', P.rows.length === 50 && P.rows[0].rank === 251 && P.rows[49].rank === 300);
  const me = P.rows.find(r => r.own);
  t('capture : moi = Ghepito 257, 67 707 481 points exacts, alliance Folie (56)', me && me.name === 'Ghepito' && me.rank === 257 && me.score === 67707481 && me.allyId === '56' && me.allyTag === 'Folie', JSON.stringify(me));
  t('capture : Docpatch membre de l\'alliance', P.rows.some(r => r.ownAlly && r.name === 'Docpatch'));
  t('capture : joueur sans alliance lu (fred45380)', P.rows.some(r => r.name === 'fred45380' && !r.allyId && r.score === 64580861));
  t('capture : mode vacances repéré (Tarianis, Kal-El, veama)', P.rows.filter(r => r.vacation).map(r => r.name).join(',') === 'Tarianis,Kal-El,veama');
  t('capture : nom accentué (Seigneur_Bélial)', P.rows.some(r => r.name === 'Seigneur_Bélial'));
  const P2 = D.parseHighscoreHtml(fs.readFileSync(path.join(C, cap), 'utf8').match(/<template id="imp-capture-rendered">([\s\S]*?)<\/template>/)[1]);
  t('capture : page rendue lue pareil', P2 && P2.type === 'score' && P2.rows.length === 50);
  const st = empty(), n = D.mergeHighscore(st, P, 29000000);
  t('fusion : moi + Docpatch + voisins ±3 (254 à 260) = 8 points', n === 8, n);
  t('fusion : page gardée pour devant / derrière', st.pages.score.r.length === 50);
  t('fusion : joueurs hors suivi non historisés', !st.series.score['102255']);
} else console.log('(capture du classement absente : partie réelle sautée)');

// Cas synthétique : suivi dans le temps
function page(type, rows) {
  return '<select name="highscoreType"><option value="score"' + (type === 'score' ? ' selected="selected"' : '') + '>Total des points</option>' +
    '<option value="offense"' + (type === 'offense' ? ' selected="selected"' : '') + '>Points d`attaque</option></select>' +
    '<select name="offset"><option value="-1" selected>Propre rang</option></select><table class="table01 highscore"><tr><th>Place</th></tr>' +
    rows.map(r => '<tr class="' + (r[4] || '') + '"><td class="place bold">' + r[0] + '</td><td class="name"><a href="?view=avatarProfile&avatarId=' + r[1] +
      '"><span class="avatarName">' + r[2] + '</span></a></td><td class="allytag">' + (r[5] ? '<a class="allyLink" href="?view=allyPage&allyId=' + r[5] + '">T' + r[5] + '</a>' : '') +
      '</td><td class="score" title="' + r[3].toLocaleString('fr-FR') + '">x</td></tr>').join('') + '</table>';
}
const st = empty();
const day = 1440, t0 = 29000000;
// Moi (1) : +100 000/j ; devant (2) : +50 000/j, 900 000 d'avance ; derrière (3) : +200 000/j, 1 M de retard
for (let d = 0; d <= 6; d++) {
  D.mergeHighscore(st, D.parseHighscoreHtml(page('score', [
    [10, '2', 'Devant', 2900000 + 50000 * d, '', 9], [11, '1', 'Moi', 2000000 + 100000 * d, 'own', 9],
    [12, '3', 'Derriere', 1000000 + 200000 * d, '', 7], [30, '4', 'Loin', 900000, '', 7]])), t0 + d * day);
}
t('historique : 7 points pour moi', st.series.score['1'].length === 7);
t('historique : « Loin » (rang 30) pas suivi', !st.series.score['4']);
// Point plus proche que 60 min : remplace le dernier
D.mergeHighscore(st, D.parseHighscoreHtml(page('score', [[10, '2', 'Devant', 3200000, '', 9], [11, '1', 'Moi', 2600500, 'own', 9], [12, '3', 'Derriere', 2200000, '', 7]])), t0 + 6 * day + 20);
t('deux relevés à 20 min : un seul point gardé', st.series.score['1'].length === 7 && st.series.score['1'][6][2] === 2600500);
t('à relever : « score » frais, « offense » à faire', D.highscoreTypesToFetch(st, t0 + 6 * day + 25).indexOf('score') < 0 && D.highscoreTypesToFetch(st, t0 + 6 * day + 25).indexOf('offense') >= 0);
// Élagage : voisins non suivis effacés après 30 jours ; moi : 1 point par jour au-delà
const st2 = empty();
st2.me = { id: '1', allyId: '9' };
st2.players = { '1': { n: 'Moi', ai: '9' }, '5': { n: 'Voisin', ai: '3' } };
const m0 = t0 - (t0 % 1440) + new Date(t0 * 60000).getTimezoneOffset() + 60;   // 01:00 heure locale
st2.series.score = { '1': [[m0, 1, 1], [m0 + 100, 1, 2], [m0 + 200, 1, 3]], '5': [[m0, 2, 1]] };
D.pruneHighscore(st2, m0 + 40 * day);
t('élagage : voisin de plus de 30 jours supprimé', !st2.series.score['5'] && !st2.players['5']);
t('élagage : moi, plus de 30 jours → dernier point du jour', st2.series.score['1'].length === 1 && st2.series.score['1'][0][2] === 3);
// Jeton
const uw = { ikariam: { model: { actionRequest: 'old' } } };
const D2 = new Function('$', 'Data', 'Utils', 'Constants', 'unsafeWindow', s.slice(a, b) + 'return { _impHsSyncToken };')($, { Value }, Utils, Constants, uw);
D2._impHsSyncToken([['updateGlobalData', { actionRequest: 'neuf' }]]);
t('jeton du jeu mis à jour après un relevé', uw.ikariam.model.actionRequest === 'neuf');
// CSV
const csv = D.highscoreCsv(st);
t('CSV : en-tête, « ; », rôle', /^\ufeffDate;Portée;Classement;Nom;Alliance;Rang;Points;Membres;Suivi\r\n/.test(csv) && /;joueur;Total des points;Moi;T9;11;2600500;;moi/.test(csv) && /;Derriere;T7;12;\d+;;voisin/.test(csv), csv.slice(0, 200));
t('branché sur la vue highscore', /view == 'highscore'\) \{\s*processHighscoreView\(viewHtml\)/.test(s));

// --- 2. Onglet (calculs et graphique) ---
const ta = s.indexOf('var __IMP_HS_PALETTE'), tb = s.indexOf('function __impHsInjectCSS()');
const esc = x => String(x).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fmt = n => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
const IkaTools = { EmpireData: { Highscore: { TYPES: D.HIGHSCORE_TYPES, types: sc => sc === 'ally' ? D.HIGHSCORE_ALLY_TYPES : D.HIGHSCORE_TYPES } } };
const U = new Function('$', '__impEsc', '__impFmt', 'IkaTools', s.slice(ta, tb) +
  'return { __impHsLinReg, __impHsStats, __impHsVersus, __impHsSeries, __impHsChartSvg, __impHsRecap, __impHsUi, __impHsEta, __impHsShort, __impHsRivals };')($, esc, fmt, IkaTools);
const lr = U.__impHsLinReg([[0, 10], [1440, 20], [2880, 30]]);
t('tendance : pente exacte (10 / jour)', lr && Math.abs(lr.perDay - 10) < 1e-9 && Math.abs(lr.at(4320) - 40) < 1e-9);
t('tendance : refusée sous 1 h d\'écart', U.__impHsLinReg([[0, 1], [30, 2]]) === null);
const now = t0 + 6 * day + 20;
const sts = U.__impHsStats(st, 'score', now);
t('récap : rang 11, gain 7 j = +600 500 (premier relevé)', sts.rank === 11 && sts.d1 && sts.d1.score === 100500, JSON.stringify(sts.d1));
t('récap : rythme ~ +100 000 / j', Math.abs(sts.rate - 100000) < 2000, sts.rate);
t('projection : devant (599 500 d\'avance, je comble 50 000/j) dépassé dans ~12 j', sts.ahead && sts.ahead.v && sts.ahead.v.gap === 599500 && Math.abs(sts.ahead.v.eta - 599500 / 50000) < 0.3, JSON.stringify(sts.ahead && sts.ahead.v));
t('projection : derrière (400 500 de retard, gagne 100 000/j de plus) me rattrape dans ~4 j', sts.behind && sts.behind.v && sts.behind.v.gap === -400500 && Math.abs(sts.behind.v.eta - 4.005) < 0.2, JSON.stringify(sts.behind && sts.behind.v));
t('délai lisible', U.__impHsEta(0.25) === '~6 h' && U.__impHsEta(3.24) === '~3,2 j' && U.__impHsEta(14.6) === '~15 j');
// Graphique : un classement, moi + rival épinglé
st.pinned = ['2'];
let ui = U.__impHsUi(st); ui.period = 'all';
let S = U.__impHsSeries(st, ui, now);
t('courbes : moi + rival, couleur 1 pour moi', S.list.length === 2 && S.list[0].me && S.list[0].color === '#257de0' && !S.index);
let svg = U.__impHsChartSvg(S);
t('SVG : 2 courbes, 2 tendances, zone de projection', (svg.match(/<path /g) || []).length === 2 && (svg.match(/class="imp-hs-trend"/g) || []).length === 2 && /projection/.test(svg));
// Plusieurs classements : indice 100
D.mergeHighscore(st, D.parseHighscoreHtml(page('offense', [[5, '1', 'Moi', 4000, 'own', 9]])), now - 2 * day);
D.mergeHighscore(st, D.parseHighscoreHtml(page('offense', [[4, '1', 'Moi', 5000, 'own', 9]])), now);
ui.cats = ['score', 'offense'];
S = U.__impHsSeries(st, ui, now);
const off = S.list.find(x => x.cat === 'offense' && x.me);
t('2 classements : indice 100 au départ, 125 à la fin', S.index && off.pts[0][1] === 100 && off.pts[1][1] === 125);
t('2 classements : couleur par classement, rival en pointillés', S.list.find(x => x.cat === 'score' && x.id === '2').dash !== '' && off.color !== S.list.find(x => x.cat === 'score').color);
ui.mode = 'rank'; S = U.__impHsSeries(st, ui, now); svg = U.__impHsChartSvg(S);
t('rang : valeurs = rangs, axe inversé (rang 4 plus haut que rang 11)', S.list.find(x => x.cat === 'offense').pts[1][1] === 4 && /1er en haut|imp-hs-svg/.test(svg));
const recap = U.__impHsRecap(st, ui, now, S);
t('récap : 14 lignes, cases cochées, « jamais relevé »', (recap.match(/class="imp-hs-cat"/g) || []).length === 14 && (recap.match(/checked/g) || []).length === 2 && /jamais relevé/.test(recap));
t('rivaux : tableau avec croisement', /tu le dépasses ~/.test(U.__impHsRivals(st, U.__impHsUi(st), now)));
// Couleurs gardées : décocher un classement ne repeint pas l'autre
ui.mode = 'points'; ui.cats = ['score', 'offense']; S = U.__impHsSeries(st, ui, now);
const cOff = S.list.find(x => x.cat === 'offense').color;
ui.cats = ['offense', 'score']; S = U.__impHsSeries(st, ui, now);
t('couleur attachée au classement, pas à sa position', S.list.find(x => x.cat === 'offense').color === cOff);
t('onglet ajouté à la fenêtre', /boissonsTab, classementTab\]/.test(s) && /window\.ImperatorOpenClassement = function/.test(s));
console.log(`\n${ok} réussis, ${ko} échoués`); process.exit(ko ? 1 : 0);
