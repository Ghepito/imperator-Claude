            // ============================================================
            // v3.29 : Classements (vue « highscore »). Chaque page de classement lue (ouverte par le
            // joueur, ou par le bouton « Tout relever » de l'onglet Classement) ajoute un point
            // daté (rang, points exacts) pour : le joueur, ses rivaux épinglés, les membres de son
            // alliance visibles et ses voisins (±3 rangs, gardés 30 jours pour les projections).
            // Temps en minutes depuis 1970 (sauvegarde plus légère).
            // ============================================================

            var HIGHSCORE_TYPES = [
                ['score', 'Total des points'], ['building_score_main', 'Ingénieur'],
                ['building_score_secondary', 'Niveaux de bâtiments'], ['research_score_main', 'Chercheur'],
                ['research_score_secondary', 'Niveau de recherche'], ['army_score_main', 'Généraux'],
                ['trader_score_secondary', 'Réserves d`or'], ['offense', 'Points d`attaque'],
                ['defense', 'Points de défense'], ['trade', 'Marchand'], ['resources', 'Matières premières'],
                ['donations', 'Donner'], ['pillaging', 'Piller'], ['piracy', 'Points de course'],
            ];
            // v3.30 : classement d'alliance (vue « highscoreAlly ») : codes différents, colonnes Membres et Moyenne.
            var HIGHSCORE_ALLY_TYPES = [
                ['score', 'Total des points'], ['avg_score', 'Moyenne de points'], ['buildingMainScore', 'Ingénieur'],
                ['buildingSecondaryScore', 'Niveaux de bâtiments'], ['researchMainScore', 'Chercheur'],
                ['researchSecondaryScore', 'Niveau de recherche'], ['armyMainScore', 'Généraux'],
                ['tradeSecondaryScore', 'Réserves d`or'], ['offenseScore', 'Points d`attaque'],
                ['defenseScore', 'Points de défense'], ['tradeMainScore', 'Marchand'], ['resourcesScore', 'Matières premières'],
                ['donationsScore', 'Donner'], ['piracyScore', 'Points de course'],
            ];
            var _IMP_HS_KEEP_DAYS = 30;     // voisins non suivis : 30 jours ; au-delà, 1 point par jour
            var _IMP_HS_NEAR = 3;           // voisins gardés autour du rang du joueur
            var _IMP_HS_FRESH_MIN = 30;     // « Tout relever » saute un classement relevé depuis moins de 30 min

            // { me: {id,name,allyId,allyTag}, players: {id: {n, a, ai}}, pinned: [id],
            //   series: {type: {id: [[t, rang, points], ...]}}, pages: {type: {t, r: [[rang, id, points]]}},
            //   labels: {type: libellé}, ui: {...réglages de l'onglet} }
            var highscoreData = new Data.Value('highscoreData',
                { me: null, players: {}, pinned: [], series: {}, pages: {}, labels: {}, ui: {} }, { version: 1 });
            // v3.30 : même forme pour les alliances (id = allyId ; points [t, rang, points, membres]).
            var highscoreAllyData = new Data.Value('highscoreAllyData',
                { kind: 'ally', me: null, players: {}, pinned: [], series: {}, pages: {}, labels: {}, ui: {} }, { version: 1 });
            function _impHsStore(scope) { return scope === 'ally' ? highscoreAllyData : highscoreData; }
            var _impHsHandlers = [];
            var _impHsBusy = null;

            function _impHsInt(v) {
                var n = parseInt(String(v == null ? '' : v).replace(/[^0-9-]/g, ''), 10);
                return isFinite(n) ? n : null;
            }

            // « 68,93M » → 68 930 000 (secours si l'infobulle exacte manque)
            function _impHsShort(txt) {
                var m = String(txt || '').replace(/\s/g, '').match(/^(-?[0-9]+(?:[.,][0-9]+)?)([kKMG]?)$/);
                if (!m) return _impHsInt(txt);
                var f = { '': 1, k: 1e3, K: 1e3, M: 1e6, G: 1e9 }[m[2]];
                return Math.round(parseFloat(m[1].replace(',', '.')) * f);
            }

            // Page de classement (HTML de la vue) → { type, label, labels, offset, rows }
            function parseHighscoreHtml(html) {
                var $h = $('<div>').html(String(html || '').replace(/<script[\s\S]*?<\/script>/gi, '')
                                                           .replace(/<img\b[^>]*>/gi, ''));
                var $sel = $h.find('select[name="highscoreType"]').first();
                if (!$sel.length || !$h.find('table.highscore').length) return null;
                var labels = {}, type = null;
                $sel.find('option').each(function() {
                    var v = $(this).attr('value'); if (!v) return;
                    labels[v] = $.trim($(this).text());
                    if ($(this).is('[selected]')) type = v;
                });
                if (!type) type = $sel.val() || null;
                var offsetOpt = $h.find('select[name="offset"] option[selected]').first();
                var rows = [];
                $h.find('table.highscore tr').each(function() {
                    var $tr = $(this), $place = $tr.find('td.place');
                    if (!$place.length) return;
                    var href = $tr.find('td.name a[href*="avatarId"]').attr('href') || '';
                    var id = (href.match(/avatarId=(\d+)/) || [])[1];
                    if (!id) return;
                    var $ally = $tr.find('td.allytag a.allyLink');
                    var $score = $tr.find('td.score');
                    var score = _impHsInt($score.attr('title'));
                    if (score == null) score = _impHsShort($.trim($score.text()));
                    rows.push({
                        rank: _impHsInt($place.text()),
                        id: id,
                        name: $.trim($tr.find('.avatarName').first().text()),
                        allyId: (($ally.attr('href') || '').match(/allyId=(\d+)/) || [])[1] || null,
                        allyTag: $.trim($ally.text()) || '',
                        score: score,
                        own: $tr.hasClass('own'),
                        ownAlly: $tr.hasClass('ownally'),
                        vacation: /vacances|vacation/i.test($tr.attr('title') || ''),
                    });
                });
                return { type: type, label: type ? labels[type] : null, labels: labels,
                         offset: offsetOpt.length ? _impHsInt(offsetOpt.attr('value')) : null, rows: rows };
            }

            // v3.30 : page du classement d'alliance → même forme que celle des joueurs (own = ma propre alliance).
            function parseHighscoreAllyHtml(html) {
                var $h = $('<div>').html(String(html || '').replace(/<script[\s\S]*?<\/script>/gi, '')
                                                           .replace(/<img\b[^>]*>/gi, ''));
                var $sel = $h.find('select[name="highscoreType"]').first();
                if (!$sel.length || !$h.find('table.highscore').length) return null;
                var labels = {}, type = null;
                $sel.find('option').each(function() {
                    var v = $(this).attr('value'); if (!v) return;
                    labels[v] = $.trim($(this).text()).replace(/ \d{2}:\d{2}(:\d{2})?$/, '');
                    if ($(this).is('[selected]')) type = v;
                });
                if (!type) type = $sel.val() || null;
                var offsetOpt = $h.find('select[name="offset"] option[selected]').first();
                var rows = [];
                $h.find('table.highscore tr').each(function() {
                    var $tr = $(this), $place = $tr.find('td.place');
                    if (!$place.length) return;
                    var $a = $tr.find('td.name a.allyLink').first();
                    var id = (($a.attr('href') || '').match(/allyId=(\d+)/) || [])[1];
                    if (!id) return;
                    var tag = (($a.attr('title') || '').match(/\(([^()]*)\)$/) || [])[1] ||
                              (($a.text() || '').match(/\(([^()]*)\)\s*$/) || [])[1] || '';
                    var $sc = $tr.find('td.score');
                    var num = function($td) { var n = _impHsInt($td.attr('title')); return n == null ? _impHsShort($.trim($td.text())) : n; };
                    var members = _impHsInt($sc.eq(0).text()), points = num($sc.eq(1)), avg = num($sc.eq(2));
                    rows.push({
                        rank: _impHsInt($place.text()), id: id,
                        name: $.trim($tr.find('.allyName').first().text()), allyId: null, allyTag: $.trim(tag),
                        score: type === 'avg_score' ? avg : points, members: members, avg: avg,
                        own: $tr.hasClass('ownally'), ownAlly: false, vacation: false,
                    });
                });
                return { type: type, label: type ? labels[type] : null, labels: labels,
                         offset: offsetOpt.length ? _impHsInt(offsetOpt.attr('value')) : null, rows: rows };
            }

            // Ajoute un point ; un point plus récent que « gap » minutes remplace le dernier.
            function _impHsAddPoint(arr, p, gap) {
                var last = arr[arr.length - 1];
                if (last && p[0] < last[0]) return;
                if (last && p[0] - last[0] < gap) arr[arr.length - 1] = p; else arr.push(p);
            }

            function _impHsDayKey(t) { var d = new Date(t * 60000); return d.getFullYear() * 400 + d.getMonth() * 32 + d.getDate(); }

            // Suivi permanent : le joueur, ses rivaux épinglés, son alliance.
            function _impHsKept(store, id) {
                var me = store.me || {};
                if (id === me.id || store.pinned.indexOf(id) >= 0) return true;
                var p = store.players[id];
                return !!(me.allyId && p && p.ai === me.allyId);
            }

            function pruneHighscore(store, now) {
                var limit = now - _IMP_HS_KEEP_DAYS * 1440;
                $.each(store.series, function(type, byId) {
                    $.each(byId, function(id, pts) {
                        if (!_impHsKept(store, id)) pts = pts.filter(function(p) { return p[0] >= limit; });
                        var out = [], day = null;
                        pts.forEach(function(p) {       // au-delà de 30 jours : le dernier point de chaque jour
                            var k = p[0] < limit ? _impHsDayKey(p[0]) : null;
                            if (k !== null && k === day) out[out.length - 1] = p; else out.push(p);
                            day = k;
                        });
                        if (out.length) byId[id] = out; else delete byId[id];
                    });
                });
                var used = {};
                if (store.me) used[store.me.id] = 1;
                store.pinned.forEach(function(id) { used[id] = 1; });
                $.each(store.series, function(t, byId) { $.each(byId, function(id) { used[id] = 1; }); });
                $.each(store.pages, function(t, pg) { (pg.r || []).forEach(function(r) { used[r[1]] = 1; }); });
                $.each(store.players, function(id) { if (!used[id]) delete store.players[id]; });
            }

            // Fusionne une page lue dans l'historique. Renvoie le nombre de points ajoutés.
            function mergeHighscore(store, parsed, now) {
                if (!parsed || !parsed.type || !parsed.rows || !parsed.rows.length) return 0;
                $.extend(store.labels, parsed.labels);
                var own = null;
                parsed.rows.forEach(function(r) { if (r.own) own = r; });
                if (own) store.me = { id: own.id, name: own.name, allyId: own.allyId, allyTag: own.allyTag, members: own.members };
                var me = store.me || {}, myRank = own ? own.rank : null, n = 0;
                var byId = store.series[parsed.type] = store.series[parsed.type] || {};
                parsed.rows.forEach(function(r) {
                    store.players[r.id] = { n: r.name, a: r.allyTag, ai: r.allyId };
                    var kept = _impHsKept(store, r.id) || r.ownAlly;
                    var near = myRank != null && Math.abs(r.rank - myRank) <= _IMP_HS_NEAR;
                    if (!kept && !near) return;
                    if (r.rank == null || r.score == null) return;
                    var pt = [now, r.rank, r.score];
                    if (r.members != null) pt.push(r.members);   // v3.30 : alliances
                    _impHsAddPoint(byId[r.id] = byId[r.id] || [], pt, kept ? 60 : 180);
                    n++;
                });
                if (own) store.pages[parsed.type] = { t: now, r: parsed.rows.map(function(r) { return [r.rank, r.id, r.score]; }) };
                pruneHighscore(store, now);
                return n;
            }

            function registerHighscoreChangedHandler(f) { _impHsHandlers.push(f); }
            function _impHsRaise(info) { _impHsHandlers.forEach(function(f) { try { f(info); } catch (e) {} }); }

            // Vue « highscore » reçue du jeu (ou du relevé groupé).
            function processHighscoreView(viewHtml, scope) {
                var parsed, V = _impHsStore(scope);
                try { parsed = scope === 'ally' ? parseHighscoreAllyHtml(viewHtml) : parseHighscoreHtml(viewHtml); } catch (e) { return null; }
                if (!parsed || !parsed.type) return null;
                try { V.load(); } catch (e) {}   // un autre onglet du jeu a pu enregistrer entre-temps
                var store = V.get();
                var added = mergeHighscore(store, parsed, Math.round(Date.now() / 60000));
                V.save();
                var info = { scope: scope === 'ally' ? 'ally' : 'player', type: parsed.type, label: parsed.label, added: added,
                             own: parsed.rows.some(function(r) { return r.own; }) };
                _impHsRaise(info);
                return info;
            }

            function getHighscoreData(scope) { return _impHsStore(scope).get(); }

            function setHighscorePinned(id, on, scope) {
                var V = _impHsStore(scope), store = V.get(), i = store.pinned.indexOf(String(id));
                if (on && i < 0) store.pinned.push(String(id));
                if (!on && i >= 0) store.pinned.splice(i, 1);
                V.save();
                _impHsRaise({ pinned: true });
            }

            function saveHighscoreUi(ui, scope) { var V = _impHsStore(scope); V.get().ui = ui; V.saveSoon(); }

            function _impHsToken() {
                try { var t = unsafeWindow.ikariam.model.actionRequest; if (t) return t; } catch (e) {}
                return $('input[name="actionRequest"]').val() || '';
            }

            // Le jeu peut renvoyer un nouveau jeton : on le reporte partout pour que l'action
            // suivante du joueur reste valide.
            function _impHsSyncToken(ajax) {
                Utils.iterateIkariamAjaxResponse(ajax || [], function(i, name, data) {
                    if (name !== Constants.IkariamAjaxResponseType.UPDATE_GLOBAL_DATA || !data) return;
                    var t = data.actionRequest;
                    if (!t || typeof t !== 'string') return;
                    try { unsafeWindow.ikariam.model.actionRequest = t; } catch (e) {}
                    $('input[name="actionRequest"]').val(t);
                });
            }

            // Classements à relever : ceux dont le dernier point du joueur a plus de 30 min.
            function highscoreTypesToFetch(store, now, types) {
                var me = store.me && store.me.id;
                return (types || HIGHSCORE_TYPES).map(function(t) { return t[0]; }).filter(function(type) {
                    var pts = me && store.series[type] && store.series[type][me];
                    return !pts || !pts.length || now - pts[pts.length - 1][0] >= _IMP_HS_FRESH_MIN;
                });
            }

            // « Tout relever » : une page à la fois, 2 s d'écart. onProgress(done, total, type, ok)
            function fetchAllHighscores(onProgress, onDone) {
                if (_impHsBusy) return false;
                var nowMin = Math.round(Date.now() / 60000);
                var todo = highscoreTypesToFetch(highscoreData.get(), nowMin).map(function(t) { return { scope: 'player', type: t }; })
                    .concat(highscoreTypesToFetch(highscoreAllyData.get(), nowMin, HIGHSCORE_ALLY_TYPES).map(function(t) { return { scope: 'ally', type: t }; }));
                var i = 0, okCount = 0, fails = 0;
                _impHsBusy = { total: todo.length, done: 0 };
                function finish(stopped) {
                    _impHsBusy = null;
                    if (onDone) try { onDone({ total: todo.length, ok: okCount, stopped: !!stopped }); } catch (e) {}
                    _impHsRaise({ fetchDone: true });
                }
                function next() {
                    if (i >= todo.length) return finish(false);
                    var job = todo[i++], type = job.type, answered = false, view = job.scope === 'ally' ? 'highscoreAlly' : 'highscore';
                    var url = 'https://' + document.domain + '/index.php?view=' + view + '&highscoreType=' + encodeURIComponent(type) +
                              '&offset=' + highscoreOffsetFor(job.scope, type) + (job.scope === 'ally' ? '&activeTab=tab_highscoreAlly' : '') +
                              '&actionRequest=' + encodeURIComponent(_impHsToken()) + '&ajax=1';
                    var watchdog = setTimeout(function() { answer(null); }, 20000);
                    function answer(ajax) {
                        if (answered) return;
                        answered = true; clearTimeout(watchdog);
                        var html = null;
                        if (ajax) {
                            _impHsSyncToken(ajax);
                            Utils.iterateIkariamAjaxResponse(ajax, function(k, name, data) {
                                if (name === Constants.IkariamAjaxResponseType.CHANGE_VIEW && data && data[0] === view) html = data[1];
                            });
                        }
                        var info = html ? processHighscoreView(html, job.scope) : null;
                        var ok = !!(info && info.own);
                        if (ok) okCount++; else fails++;
                        _impHsBusy && (_impHsBusy.done = i);
                        if (onProgress) try { onProgress(i, todo.length, (job.scope === 'ally' ? 'alliance ' : '') + type, ok); } catch (e) {}
                        if (fails >= 2 && !okCount) return finish(true);   // le jeu ne répond pas comme prévu : on arrête
                        setTimeout(next, 2000);
                    }
                    Utils.backgroundFetchIkariamFullPage(url, function(resp, ajax) { answer(ajax); }, { method: 'GET' });
                }
                if (!todo.length) { setTimeout(function() { finish(false); }, 0); return true; }
                next();
                return true;
            }

            function isFetchingHighscores() { return _impHsBusy; }

            // Page à demander : joueurs, « propre rang » (-1) ; alliances, la page de 50 où était mon alliance.
            function highscoreOffsetFor(scope, type) {
                if (scope !== 'ally') return -1;
                var st = highscoreAllyData.get(), me = st.me && st.me.id;
                var pts = me && st.series[type] && st.series[type][me];
                if (!pts || !pts.length) pts = me && st.series.score && st.series.score[me];
                var rank = pts && pts.length ? pts[pts.length - 1][1] : 1;
                return Math.max(0, Math.floor((rank - 1) / 50) * 50);
            }

            function _impHsDate(t) {
                var d = new Date(t * 60000), z = function(n) { return (n < 10 ? '0' : '') + n; };
                return d.getFullYear() + '-' + z(d.getMonth() + 1) + '-' + z(d.getDate()) + ' ' + z(d.getHours()) + ':' + z(d.getMinutes());
            }

            // Historique complet au format CSV (séparateur « ; », pour un tableur français).
            // v3.30 : joueurs puis alliances (colonne Portée ; Membres pour les alliances).
            function highscoreCsv(store, allyStore) {
                var q = function(s) { s = String(s == null ? '' : s); return /[;"\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
                var lines = ['Date;Portée;Classement;Nom;Alliance;Rang;Points;Membres;Suivi'];
                [[store, HIGHSCORE_TYPES, 'joueur'], [allyStore, HIGHSCORE_ALLY_TYPES, 'alliance']].forEach(function(sc) {
                    var st = sc[0]; if (!st) return;
                    var me = st.me || {};
                    sc[1].forEach(function(t) {
                        var byId = st.series[t[0]]; if (!byId) return;
                        $.each(byId, function(id, pts) {
                            var p = st.players[id] || {};
                            var role = id === me.id ? (sc[2] === 'alliance' ? 'mon alliance' : 'moi') : st.pinned.indexOf(id) >= 0 ? 'rival'
                                     : (me.allyId && p.ai === me.allyId) ? 'alliance' : 'voisin';
                            pts.forEach(function(x) {
                                lines.push([_impHsDate(x[0]), sc[2], q(st.labels[t[0]] || t[1]), q(p.n || id), q(p.a || ''), x[1], x[2],
                                            x[3] == null ? '' : x[3], role].join(';'));
                            });
                        });
                    });
                });
                return '﻿' + lines.join('\r\n');
            }
            // fin des classements (v3.29-v3.30)
