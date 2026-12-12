// v3.32 : durée des livraisons lue dans le formulaire d'envoi, Poséidon pris au départ et perdu en route.
// Valeurs de référence : formulaire Transporter du 12/12/2026 (jeu 17.7.0), Poséidon niveau 5 actif,
// le jeu affiche « Durée du voyage : 22m 13s » (1 333 s).
const fs = require('fs');
const s = fs.readFileSync(process.argv[2], 'utf8');
let ok = 0, ko = 0;
const t = (n, c, x = '') => { if (c) { ok++; console.log('PASS', n); } else { ko++; console.log('FAIL', n, x); } };
const _v = (s.match(/@version\s+([0-9.]+)/) || [])[1] || '0', _n = v => v.split('.').map(Number), _ge = (a, b) => (a[0] - b[0]) || ((a[1] || 0) - (b[1] || 0));
t('version >= 3.32', _ge(_n(_v), _n('3.32')) >= 0, _v);
t('nom et version d\'accord', (s.match(/@name\s+Imperator v([0-9.]+)/) || [])[1] === _v);

// Extrait le texte d'une fonction nommée (accolades équilibrées)
function fn(name) {
  const a = s.indexOf('function ' + name + '(');
  if (a < 0) throw new Error('fonction introuvable : ' + name);
  let i = s.indexOf('{', a), depth = 0;
  for (; i < s.length; i++) {
    if (s[i] === '{') depth++;
    else if (s[i] === '}' && --depth === 0) break;
  }
  return s.slice(a, i + 1);
}
const Constants = { Time: { MILLIS_PER_SECOND: 1000 },
                    Movements: { Stage: { LOADING: 'loading', EN_ROUTE: 'en_route' }, EventType: { DATA_UPDATED: 'upd' } } };
const $ = { each: (o, f) => Object.keys(o || {}).forEach(k => f(k, o[k])), extend: Object.assign };
let gameNow = 1797065342000;   // 12/12/2026 09:49:02 (heure serveur)
const View = { gameTimeNow: () => gameNow };
let civ = { poseidon: null, movements: {} };
const getCivilizationData = () => civ;
const lib = new Function('Constants', '$', 'View', 'getCivilizationData', 'console',
  fn('journeySeconds') + fn('arrivalWithPoseidon') + fn('currentPoseidon') + fn('readTransportSpeed') +
  'return { journeySeconds, arrivalWithPoseidon, currentPoseidon, readTransportSpeed };')(
  Constants, $, View, getCivilizationData, { log() {}, warn() {} });

// 1) Lecture du formulaire (transportConfig du jeu)
const cfg = { journeyDuration: 1333, transporterSpeed: 60, poseidonEffect: 1, tritonInjectorLevel: 0, governmentBonus: 1,
              fleetJourneyTime: 72000, distance: 3.1622776601683795228, loadingSpeed: 201.2, queueTime: 1797065342,
              marineChartArchiveBonus: 0.877551, worldBonus: 1.25, minimumJourneyDuration: 90, needsLoading: 1 };
let r = lib.readTransportSpeed({ transportConfig: cfg }, 0, gameNow);
t('durée avec Poséidon = 1 333 s (22m 13s, comme le jeu)', r && r.profile.dW === 1333000, r && r.profile.dW);
t('durée sans Poséidon = 2 665 s', r && r.profile.dN === 2665000, r && r.profile.dN);
t('effet de Poséidon lu (+100 %)', r && r.poseidonEffect === 1);
t('départ = file du port (sans cargaison)', r && r.depart === 1797065342000, r && r.depart);
t('paramètres mémorisés (Archive, monde)', r && r.params.archiveBonus === 0.877551 && r.params.worldBonus === 1.25);
r = lib.readTransportSpeed({ transportConfig: cfg }, 100600, gameNow);
t('chargement : 100 600 / 201,2 = 500 s', r && r.depart === 1797065342000 + 500000, r && r.depart);
r = lib.readTransportSpeed({ transportConfig: Object.assign({}, cfg, { queueTime: 1797065342 + 900 }) }, 0, gameNow);
t('file d\'attente du port respectée', r && r.depart === 1797065342000 + 900000);
r = lib.readTransportSpeed({ transportConfig: cfg, journeyDurationTriton: { transporterSpeed: 110, tritonInjectorLevel: 1,
      journeyDuration: 0, marineChartArchiveBonus: 0.877551, worldBonus: 1.25, minimumJourneyDuration: 90 } }, 0, gameNow);
// tirant d'eau max (vitesse 110) + Triton 1 : ceil(110*1.25)=138 ; avec P. : 138*3 = 414 ; sans : 138*2 = 276
t('curseurs lus : tirant d\'eau et Triton', r && r.profile.dW === Math.ceil(3.1622776601683795 * 72000 / 414 * 0.877551) * 1000 &&
  r.profile.dN === Math.ceil(3.1622776601683795 * 72000 / 276 * 0.877551) * 1000, r && [r.profile.dW, r.profile.dN]);
t('sans transportConfig : rien (ancien calcul)', lib.readTransportSpeed({}, 0, gameNow) === null);
r = lib.readTransportSpeed({ transportConfig: Object.assign({}, cfg, { poseidonEffect: 0, journeyDuration: 2665 }) }, 0, gameNow);
t('sans Poséidon : une seule durée', r && r.profile.dW === r.profile.dN && r.profile.dW === 2665000);

// 2) Arrivée par morceaux
const A = lib.arrivalWithPoseidon, D = 1797065342000;
const sp = u => ({ depart: D, dW: 1333000, dN: 2665000, until: u });
t('Poséidon tout le trajet : 22m 13s', A(sp(null)) === D + 1333000);
t('Poséidon fini après l\'arrivée : 22m 13s', A(sp(D + 3600000)) === D + 1333000);
t('Poséidon fini avant le départ : 44m 25s', A(sp(D - 1000)) === D + 2665000);
// coupé à 10:00:02 (11 min) : 49,51 % faits, il reste 50,49 % de 44m 25s
const cut = A(sp(D + 660000));
t('Poséidon coupé à 11 min : arrivée 10:22:27', Math.abs(cut - (D + 2005495)) <= 1, cut - D);

// 3) Mouvement : fin de Poséidon appliquée, jamais prolongée
const mvProto = new Function('Constants', '$', 'arrivalWithPoseidon',
  'return {' +
  ' getArrivalTime: ' + fn('getArrivalTime') + ',' +
  ' _hasSpeed: ' + fn('hasSpeed') + ',' +
  ' _anchorSpeedTo: ' + fn('anchorSpeedTo') + ',' +
  ' _setPoseidonEnd: ' + fn('setPoseidonEnd') + ', _cancelTimer(){}, _startTimer(){ this.timers = (this.timers||0)+1; } };');
const proto = mvProto(Constants, $, A);
proto.getCompletionTime = function () { return this.completionTime; };
function mv(o) { return Object.assign(Object.create(proto), o); }

let m = mv({ stage: 'en_route', completionTime: D + 1333000, _speed: sp(null) });
t('fin de Poséidon à 11 min : arrivée recalculée', m._setPoseidonEnd(D + 660000) === true &&
  Math.abs(m.completionTime - (D + 2005495)) <= 1 && m.timers === 1, m.completionTime - D);
t('réactivation (fin plus tardive) : rien ne change', m._setPoseidonEnd(D + 5000000) === false &&
  Math.abs(m.completionTime - (D + 2005495)) <= 1);
m = mv({ stage: 'en_route', completionTime: D + 2665000, _speed: { depart: D, dW: 2665000, dN: 2665000, until: null } });
t('parti sans Poséidon : pas concerné', m._setPoseidonEnd(D + 60000) === false && m.completionTime === D + 2665000);
m = mv({ stage: 'loading', completionTime: D + 500000, _speed: { depart: null, dW: 1333000, dN: 2665000, until: null } });
t('en chargement : arrivée = départ + 22m 13s', m.getArrivalTime() === D + 500000 + 1333000);
t('en chargement : fin de Poséidon avant le départ -> 44m 25s',
  m._setPoseidonEnd(D + 100000) === true && m.getArrivalTime() === D + 500000 + 2665000);
m = mv({ stage: 'en_route', completionTime: 0, _speed: { depart: null, dW: 1333000, dN: 2665000, until: D + 660000 } });
m._anchorSpeedTo(D + 2005495);
t('Conseiller militaire : départ recalé sur l\'heure exacte', Math.abs(m._speed.depart - D) <= 2, m._speed.depart - D);

// 4) État de Poséidon appliqué à tous les transports en mer
const civProto = new Function('Constants', '$', 'View', 'console',
  'return { _updatePoseidon: ' + fn('updatePoseidon') + ' };')(Constants, $, View, { log() {} });
civ = Object.assign(Object.create(civProto), { movements: {
  a: mv({ stage: 'en_route', completionTime: D + 1333000, _speed: sp(null) }),
  b: mv({ stage: 'en_route', completionTime: D + 2665000, _speed: { depart: D, dW: 2665000, dN: 2665000, until: null } }) } });
gameNow = D + 660000;
let ch = [];
t('Temple : Poséidon terminé -> transports partis avec lui recalculés', civ._updatePoseidon(0, null, ch) === 1 && ch.length === 1 &&
  Math.abs(civ.movements.a.completionTime - (D + 2005495)) <= 1 && civ.movements.b.completionTime === D + 2665000);
t('état mémorisé : inactif', civ.poseidon.effect === 0);
civ.movements.c = mv({ stage: 'en_route', completionTime: D + 660000 + 1333000, _speed: { depart: D + 660000, dW: 1333000, dN: 2665000, until: null } });
ch = [];
civ._updatePoseidon(1, D + 7200000, ch);
t('Temple : actif jusqu\'à H+2 -> fin connue reportée sur les transports', civ.movements.c._speed.until === D + 7200000 &&
  civ.movements.c.completionTime === D + 660000 + 1333000 && Math.abs(civ.movements.a.completionTime - (D + 2005495)) <= 1);
civ._updatePoseidon(1, null, []);
t('formulaire (effet sans fin) : la fin connue du Temple est gardée', civ.poseidon.until === D + 7200000);
gameNow = D;
civ.poseidon = { effect: 0.5, until: D + 1000 };
t('Poséidon actif maintenant', lib.currentPoseidon().effect === 0.5);
gameNow = D + 2000;
t('Poséidon expiré : inactif', lib.currentPoseidon().effect === 0);

// 5) Synthèse des Temples de Poséidon
const temples = new Function('$', 'var IMP_POSEIDON_RE = /Pos[eé]idon/i; var IMP_POSEIDON_EFFECT = [0, 0.1, 0.3, 0.5, 0.7, 1.0];' +
  fn('poseidonFromTemples') + ' return poseidonFromTemples;')($);
const now = 1e12;
let po = temples({ 1: { name: 'Temple de Poséidon', level: 5, activeEnd: now + 3600000 },
                   2: { name: 'Temple de Poséidon', level: 3, activeEnd: null },
                   3: { name: 'Forge de Héphaïstos', level: 5, activeEnd: now + 9e6 } }, now);
t('un Temple actif suffit (niveau 5 : +100 %)', po && po.effect === 1 && po.endLocal === now + 3600000);
po = temples({ 1: { name: 'Temple de Poséidon', level: 5, activeEnd: now - 1000 } }, now);
t('aucun Temple actif : terminé', po && po.effect === 0 && po.endLocal === null);
t('pas de Temple de Poséidon : rien', temples({ 3: { name: 'Forge de Héphaïstos', activeEnd: now + 1 } }, now) === null);

// 6) Branchements
t('formulaire : réglages lus et profil posé', /speed = readTransportSpeed\(unsafeWindow, totalResources, View\.gameTimeNow\(\)\)/.test(s) &&
  /movement\._speed = speed\.profile;/.test(s) && /civ\._updatePoseidon\(speed\.poseidonEffect, null, changes\)/.test(s));
t('Temple : Poséidon appliqué aux transports', /if \(IMP_POSEIDON_RE\.test\(m\.name\)\) applyPoseidonFromTemples\(store\);/.test(s));
t('Conseiller militaire : profil repris et calé', /keepSpeed\(p, e\);/.test(s) && /mv\._anchorSpeedTo\(p\.completion\)/.test(s));
t('fin de chargement : arrivée par morceaux', /this\.completionTime = arrivalWithPoseidon\(this\._speed\);/.test(s));
console.log(`\n${ok} réussis, ${ko} échoués`); process.exit(ko ? 1 : 0);
