        /* ===== v3.29 : Onglet Classement =====
         * Suivi des 14 classements du jeu : tableau récapitulatif (qui sert aussi de sélecteur),
         * graphique en courbes (points, indice 100 ou rang), tendance linéaire, projections de
         * dépassement, rivaux épinglés, membres de l'alliance, export CSV.
         * Temps des données en minutes depuis 1970. */

        var __IMP_HS_PALETTE = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'];
        var __IMP_HS_DASH = ['', '7 4', '2 3', '10 3 2 3'];
        var __IMP_HS_PERIODS = [['1', '24 h', 1440], ['7', '7 j', 10080], ['30', '30 j', 43200], ['90', '90 j', 129600], ['all', 'Tout', Infinity]];
        var __impHsChart = null;   // géométrie du dernier graphique (survol)

        // v3.30 : portée affichée (joueur ou alliance), gardée dans les réglages du joueur.
        function __impHsScope() {
            try { return (IkaTools.EmpireData.Highscore.get().ui || {}).scope === 'ally' ? 'ally' : 'player'; } catch (e) { return 'player'; }
        }
        function __impHsIsAlly(store) { return !!(store && store.kind === 'ally'); }
        function __impHsMeLabel(store) {
            if (!__impHsIsAlly(store)) return 'Moi';
            var p = store.me && store.players[store.me.id];
            return (p && p.a) || 'Nous';
        }

        function __impHsUi(store) {
            var ui = $.extend({ cats: ['score'], mode: 'points', period: '7', trend: true, ally: false,
                                hidden: [], ccol: {}, pcol: {} }, store.ui || {});
            if (!ui.cats.length) ui.cats = ['score'];
            return ui;
        }

        // Régression linéaire (moindres carrés) ; x en minutes. Renvoie la pente par jour.
        function __impHsLinReg(pts) {
            var n = pts.length;
            if (n < 2 || pts[n - 1][0] - pts[0][0] < 60) return null;
            var sx = 0, sy = 0, sxx = 0, sxy = 0, x0 = pts[0][0];
            pts.forEach(function(p) { var x = p[0] - x0; sx += x; sy += p[1]; sxx += x * x; sxy += x * p[1]; });
            var d = n * sxx - sx * sx;
            if (!d) return null;
            var a = (n * sxy - sx * sy) / d, b = (sy - a * sx) / n;
            return { a: a, b: b - a * x0, perDay: a * 1440, at: function(t) { return a * t + b - a * x0; } };
        }

        // Dernier point à l'instant t ou avant.
        function __impHsAt(pts, t) {
            var r = null;
            for (var i = 0; i < pts.length && pts[i][0] <= t; i++) r = pts[i];
            return r;
        }

        // Rythme (points/jour) sur les 7 derniers jours.
        function __impHsRate(pts, now) {
            if (!pts) return null;
            var lr = __impHsLinReg(pts.filter(function(p) { return p[0] >= now - 10080; }).map(function(p) { return [p[0], p[2]]; }));
            return lr ? lr.perDay : null;
        }

        // Écart, rythmes et délai de croisement entre le joueur et un autre (gap > 0 : l'autre est devant).
        function __impHsVersus(store, type, otherId, now) {
            var me = store.me && store.me.id, byId = store.series[type] || {};
            var mine = byId[me], theirs = byId[otherId];
            if (!mine || !mine.length || !theirs || !theirs.length) return null;
            var my = mine[mine.length - 1], th = theirs[theirs.length - 1];
            var r = { rank: th[1], score: th[2], gap: th[2] - my[2], myRate: __impHsRate(mine, now),
                      rate: __impHsRate(theirs, now), eta: null };
            if (r.myRate != null && r.rate != null) {
                var closing = (r.gap > 0 ? r.myRate - r.rate : r.rate - r.myRate);
                r.closing = closing;
                if (closing > 0) r.eta = Math.abs(r.gap) / closing;   // en jours
            }
            return r;
        }

        // Ligne du tableau récapitulatif pour un classement.
        function __impHsStats(store, type, now) {
            var me = store.me && store.me.id, pts = me && store.series[type] && store.series[type][me];
            if (!pts || !pts.length) return null;
            var last = pts[pts.length - 1];
            // Valeur à l'instant voulu ; historique plus court : depuis le premier relevé, s'il couvre
            // au moins la moitié de la durée (signalé « partiel »).
            function since(min) {
                var p = __impHsAt(pts, now - min), partial = false;
                if (!p && now - pts[0][0] >= min / 2 && pts[0] !== last) { p = pts[0]; partial = true; }
                return p ? { score: last[2] - p[2], rank: p[1] - last[1], partial: partial, from: p[0] } : null;
            }
            var s = { rank: last[1], score: last[2], age: now - last[0], d1: since(1440), d7: since(10080),
                      d30: since(43200), rate: __impHsRate(pts, now), ahead: null, behind: null };
            var page = store.pages[type];
            if (page && page.r) {
                var myRow = null;
                page.r.forEach(function(r) { if (r[1] === me) myRow = r; });
                if (myRow) page.r.forEach(function(r) {
                    if (r[0] === myRow[0] - 1) s.ahead = { id: r[1], v: __impHsVersus(store, type, r[1], now), score: r[2] };
                    if (r[0] === myRow[0] + 1) s.behind = { id: r[1], v: __impHsVersus(store, type, r[1], now), score: r[2] };
                });
            }
            return s;
        }

        // Couleurs : attribuées à l'entité (classement ou joueur) et gardées tant qu'elle est affichée.
        function __impHsAssign(map, keys, fixed) {
            var used = {}, out = {};
            if (fixed) { out[fixed] = 0; used[0] = 1; }
            keys.forEach(function(k) {
                if (k === fixed) return;
                if (map[k] != null && !used[map[k]]) { out[k] = map[k]; used[map[k]] = 1; }
            });
            keys.forEach(function(k) {
                if (out[k] != null) return;
                for (var i = 0; i < __IMP_HS_PALETTE.length; i++) if (!used[i]) { out[k] = i; used[i] = 1; return; }
            });
            return out;
        }

        // Courbes à tracer.
        function __impHsSeries(store, ui, now) {
            var per = __IMP_HS_PERIODS.filter(function(p) { return p[0] === ui.period; })[0] || __IMP_HS_PERIODS[1];
            var from = now - per[2], me = store.me && store.me.id;
            var cats = ui.cats.filter(function(c) { return store.series[c]; });
            var players = me ? [me] : [];
            store.pinned.forEach(function(id) { if (ui.hidden.indexOf(id) < 0 && players.indexOf(id) < 0) players.push(id); });
            if (ui.ally && store.me && store.me.allyId) {
                $.each(store.players, function(id, p) {
                    if (p.ai === store.me.allyId && players.indexOf(id) < 0 && ui.hidden.indexOf(id) < 0) players.push(id);
                });
            }
            var multi = ui.cats.length > 1, index = multi && ui.mode === 'points';
            var list = [];
            cats.forEach(function(c) {
                players.forEach(function(id, pi) {
                    var pts = ((store.series[c] || {})[id] || []).filter(function(p) { return p[0] >= from; });
                    if (!pts.length) return;
                    var base = pts[0][2] || 1;
                    list.push({ cat: c, id: id, pi: pi, me: id === me, raw: pts,
                                pts: pts.map(function(p) { return [p[0], ui.mode === 'rank' ? p[1] : index ? p[2] / base * 100 : p[2]]; }) });
                });
            });
            var keys = [];
            list.forEach(function(s) { var k = multi ? s.cat : s.id; if (keys.indexOf(k) < 0) keys.push(k); });
            var col = multi ? __impHsAssign(ui.ccol, keys) : __impHsAssign(ui.pcol, keys, me);
            if (multi) ui.ccol = $.extend({}, ui.ccol, col); else ui.pcol = $.extend({}, ui.pcol, col);
            var shown = list.filter(function(s) { return col[multi ? s.cat : s.id] != null; }).slice(0, __IMP_HS_PALETTE.length);
            shown.forEach(function(s) {
                var p = store.players[s.id] || {}, lab = store.labels[s.cat] || s.cat;
                s.color = __IMP_HS_PALETTE[col[multi ? s.cat : s.id]];
                s.dash = multi ? __IMP_HS_DASH[Math.min(s.pi, __IMP_HS_DASH.length - 1)] : '';
                s.name = s.me ? __impHsMeLabel(store) : (p.n || s.id);
                s.label = multi ? (lab + (s.me ? '' : ' · ' + s.name)) : (s.name + (p.a && !s.me ? ' [' + p.a + ']' : ''));
                s.trend = ui.trend ? __impHsLinReg(s.pts) : null;
            });
            return { list: shown, hidden: list.length - shown.length, from: per[2] === Infinity ? null : from,
                     index: index, multi: multi, mode: ui.mode, now: now };
        }

        function __impHsShort(n) {
            if (n == null || !isFinite(n)) return '—';
            var a = Math.abs(n), f = function(x, d) { return x.toFixed(d).replace('.', ','); };
            if (a >= 1e9) return f(n / 1e9, 2) + ' G';
            if (a >= 1e6) return f(n / 1e6, 2) + ' M';
            if (a >= 1e4) return f(n / 1e3, 1) + ' k';
            return __impFmt(n);
        }
        function __impHsSigned(n, short) {
            if (n == null || !isFinite(n)) return '—';
            return (n > 0 ? '+' : n < 0 ? '−' : '') + (short ? __impHsShort(Math.abs(n)) : __impFmt(Math.abs(n)));
        }
        function __impHsEta(days) {
            if (days == null || !isFinite(days)) return null;
            if (days < 1) return '~' + Math.max(1, Math.round(days * 24)) + ' h';
            return '~' + (days < 10 ? days.toFixed(1).replace('.', ',') : Math.round(days)) + ' j';
        }
        function __impHsAge(min) {
            if (min == null) return '';
            if (min < 2) return 'à l’instant';
            if (min < 60) return 'il y a ' + min + ' min';
            if (min < 2880) return 'il y a ' + Math.round(min / 60) + ' h';
            return 'il y a ' + Math.round(min / 1440) + ' j';
        }
        function __impHsDate(t, withTime) {
            var d = new Date(t * 60000), z = function(n) { return (n < 10 ? '0' : '') + n; };
            return z(d.getDate()) + '/' + z(d.getMonth() + 1) + (withTime ? ' ' + z(d.getHours()) + ':' + z(d.getMinutes()) : '');
        }

        function __impHsNiceTicks(lo, hi, count) {
            if (hi === lo) { hi = lo + 1; lo = lo - 1; }
            var step = Math.pow(10, Math.floor(Math.log10((hi - lo) / count)));
            [1, 2, 2.5, 5, 10].some(function(m) { if ((hi - lo) / (step * m) <= count) { step *= m; return true; } });
            var out = [];
            for (var v = Math.ceil(lo / step) * step; v <= hi + step * 1e-9; v += step) out.push(+v.toFixed(10));
            return out;
        }

        // Graphique SVG (une seule échelle verticale).
        function __impHsChartSvg(S) {
            var W = 1100, H = 330, L = 72, R = 150, T = 14, B = 30, pw = W - L - R, ph = H - T - B;
            if (!S.list.length) {
                __impHsChart = null;
                return '<div class="imp-hs-empty">Aucun relevé pour cette sélection et cette période. ' +
                       'Ouvre le classement dans le jeu ou clique sur « Tout relever ».</div>';
            }
            var tMin = Infinity, tMax = -Infinity, vMin = Infinity, vMax = -Infinity;
            S.list.forEach(function(s) { s.pts.forEach(function(p) {
                tMin = Math.min(tMin, p[0]); tMax = Math.max(tMax, p[0]); vMin = Math.min(vMin, p[1]); vMax = Math.max(vMax, p[1]);
            }); });
            if (S.from != null) tMin = Math.min(tMin, Math.max(S.from, tMin - 60));
            var span = Math.max(tMax - tMin, 60), tEnd = tMax;
            var anyTrend = S.list.some(function(s) { return s.trend; });
            if (anyTrend) {
                tEnd = tMax + span * 0.2;
                S.list.forEach(function(s) { if (s.trend) { var v = s.trend.at(tEnd); vMin = Math.min(vMin, v); vMax = Math.max(vMax, v); } });
            }
            if (S.mode === 'rank') vMin = Math.max(1, vMin);
            var pad = (vMax - vMin) * 0.06 || Math.max(1, Math.abs(vMax) * 0.02);
            var lo = vMin - pad, hi = vMax + pad;
            if (S.mode === 'rank') lo = Math.max(0.5, lo);
            var x = function(t) { return L + (t - tMin) / (tEnd - tMin || 1) * pw; };
            var y = S.mode === 'rank' ? function(v) { return T + (v - lo) / (hi - lo) * ph; }    // rang 1 en haut
                                      : function(v) { return T + (hi - v) / (hi - lo) * ph; };
            var fmtV = S.mode === 'rank' ? function(v) { return __impFmt(v); }
                     : S.index ? function(v) { return v.toFixed(1).replace('.', ','); } : __impHsShort;
            var fmtAx = function(v) { return S.mode === 'rank' ? __impFmt(v) : (S.index ? fmtV(v) : __impHsShort(v)).replace(/,0+( |$)/, '$1').replace(/(,\d*?)0+( |$)/, '$1$2'); };
            var o = ['<svg class="imp-hs-svg" viewBox="0 0 ' + W + ' ' + H + '" width="100%" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Évolution des classements">'];
            // grille et axe vertical
            __impHsNiceTicks(lo, hi, 6).forEach(function(v) {
                if (S.mode === 'rank' && (v < 1 || v % 1)) return;
                var yy = y(v).toFixed(1);
                o.push('<line x1="' + L + '" x2="' + (L + pw) + '" y1="' + yy + '" y2="' + yy + '" class="imp-hs-grid"/>');
                o.push('<text x="' + (L - 6) + '" y="' + yy + '" class="imp-hs-ax" text-anchor="end" dy="0.32em">' + fmtAx(v) + '</text>');
            });
            if (S.index) { var y100 = y(100); if (y100 > T && y100 < T + ph) o.push('<line x1="' + L + '" x2="' + (L + pw) + '" y1="' + y100.toFixed(1) + '" y2="' + y100.toFixed(1) + '" class="imp-hs-base"/>'); }
            // axe du temps
            var steps = [60, 180, 360, 720, 1440, 2880, 10080, 20160, 43200], st = steps[steps.length - 1];
            steps.some(function(s) { if ((tEnd - tMin) / s <= 8) { st = s; return true; } });
            var off = new Date().getTimezoneOffset();
            for (var t = Math.ceil((tMin - off * -1) / st) * st + off * -1; t <= tEnd; t += st) {
                var xx = x(t).toFixed(1), d = new Date(t * 60000), midnight = !d.getHours() && !d.getMinutes();
                var lab = st < 1440 && !midnight ? __impHsDate(t, true).slice(6) : __impHsDate(t);
                o.push('<line x1="' + xx + '" x2="' + xx + '" y1="' + (T + ph) + '" y2="' + (T + ph + 4) + '" class="imp-hs-axl"/>');
                o.push('<text x="' + xx + '" y="' + (T + ph + 17) + '" class="imp-hs-ax" text-anchor="middle">' + lab + '</text>');
            }
            if (anyTrend) {
                var xn = x(tMax).toFixed(1);
                o.push('<rect x="' + xn + '" y="' + T + '" width="' + (L + pw - xn).toFixed(1) + '" height="' + ph + '" class="imp-hs-future"/>');
                o.push('<text x="' + (+xn + 4) + '" y="' + (T + 11) + '" class="imp-hs-ax">projection</text>');
            }
            o.push('<line x1="' + L + '" x2="' + (L + pw) + '" y1="' + (T + ph) + '" y2="' + (T + ph) + '" class="imp-hs-axl"/>');
            // tendances puis courbes (le joueur dessus)
            var order = S.list.slice().sort(function(a, b) { return (a.me ? 1 : 0) - (b.me ? 1 : 0); });
            order.forEach(function(s) {
                if (!s.trend) return;
                var t0 = s.pts[0][0];
                o.push('<line x1="' + x(t0).toFixed(1) + '" y1="' + y(s.trend.at(t0)).toFixed(1) + '" x2="' + x(tEnd).toFixed(1) +
                       '" y2="' + y(s.trend.at(tEnd)).toFixed(1) + '" stroke="' + s.color + '" class="imp-hs-trend"/>');
            });
            order.forEach(function(s) {
                var d = s.pts.map(function(p, i) { return (i ? 'L' : 'M') + x(p[0]).toFixed(1) + ' ' + y(p[1]).toFixed(1); }).join('');
                var w = s.me ? 2.5 : 1.75;
                if (s.pts.length > 1) o.push('<path d="' + d + '" fill="none" stroke="' + s.color + '" stroke-width="' + w + '" stroke-linejoin="round" stroke-linecap="round"' + (s.dash ? ' stroke-dasharray="' + s.dash + '"' : '') + '/>');
                var lp = s.pts[s.pts.length - 1];
                o.push('<circle cx="' + x(lp[0]).toFixed(1) + '" cy="' + y(lp[1]).toFixed(1) + '" r="4" fill="' + s.color + '" class="imp-hs-dot"/>');
            });
            // étiquettes en bout de courbe (≤ 4 courbes), écartées pour ne pas se chevaucher
            if (S.list.length <= 4) {
                var labs = S.list.map(function(s) {
                    var lp = s.pts[s.pts.length - 1], tv = s.trend ? s.trend.at(tEnd) : lp[1];
                    return { s: s, y: y(tv) };
                }).sort(function(a, b) { return a.y - b.y; });
                labs.forEach(function(l) { l.y = Math.max(T + 6, Math.min(T + ph - 6, l.y)); });
                for (var i = 1; i < labs.length; i++) if (labs[i].y - labs[i - 1].y < 14) labs[i].y = labs[i - 1].y + 14;
                var over = labs.length ? labs[labs.length - 1].y - (T + ph - 6) : 0;   // repoussées sous le cadre : on remonte
                if (over > 0) labs.forEach(function(l) { l.y -= over; });
                labs.forEach(function(l) {
                    var lp = l.s.pts[l.s.pts.length - 1];
                    o.push('<circle cx="' + (L + pw + 10) + '" cy="' + l.y.toFixed(1) + '" r="4" fill="' + l.s.color + '"/>');
                    o.push('<text x="' + (L + pw + 18) + '" y="' + l.y.toFixed(1) + '" dy="0.32em" class="imp-hs-end">' +
                           __impEsc(l.s.label.length > 18 ? l.s.label.slice(0, 17) + '…' : l.s.label) + ' ' + fmtV(lp[1]) + '</text>');
                });
            }
            o.push('<line class="imp-hs-cross" x1="0" x2="0" y1="' + T + '" y2="' + (T + ph) + '" style="display:none"/>');
            o.push('<g class="imp-hs-hdots"></g>');
            o.push('<rect class="imp-hs-hit" x="' + L + '" y="' + T + '" width="' + pw + '" height="' + ph + '" fill="transparent"/>');
            o.push('</svg>');
            __impHsChart = { L: L, T: T, pw: pw, ph: ph, W: W, x: x, y: y, tMin: tMin, tEnd: tEnd, S: S, fmtV: fmtV };
            return o.join('');
        }

        function __impHsSlopeTxt(S, perDay) {
            var a = Math.abs(perDay), dec = function(x, d) { return x.toFixed(d).replace('.', ','); };
            if (S.mode === 'rank') return (perDay < 0 ? '▲ ' : perDay > 0 ? '▼ ' : '') + (a < 10 ? dec(a, 1) : Math.round(a)) + ' rang/j';
            if (S.index) return (perDay >= 0 ? '+' : '−') + dec(a, 2) + ' pt d’indice/j';
            return __impHsSigned(perDay, true) + '/j';
        }

        function __impHsLegend(S) {
            if (S.list.length < 2) return '';
            return '<div class="imp-hs-legend">' + S.list.map(function(s) {
                var sw = '<svg width="26" height="10"><line x1="1" x2="25" y1="5" y2="5" stroke="' + s.color + '" stroke-width="' + (s.me ? 3 : 2) + '"' + (s.dash ? ' stroke-dasharray="' + s.dash + '"' : '') + '/></svg>';
                var tr = s.trend ? ' <span class="imp-hs-muted">' + __impHsSlopeTxt(S, s.trend.perDay) + '</span>' : '';
                return '<span class="imp-hs-leg">' + sw + __impEsc(s.label) + tr + '</span>';
            }).join('') + (S.hidden ? '<span class="imp-hs-muted">+' + S.hidden + ' courbe(s) non affichée(s) (8 au plus)</span>' : '') + '</div>';
        }

        function __impHsPlayerName(store, id) {
            var p = store.players[id] || {};
            return __impEsc(p.n || id) + (p.a ? ' <span class="imp-hs-muted">[' + __impEsc(p.a) + ']</span>' : '');
        }

        function __impHsVsCell(store, side, w) {
            if (!w) return '<td class="imp-hs-muted">—</td>';
            var v = w.v, txt = '';
            var name = __impHsPlayerName(store, w.id);
            if (!v) return '<td>' + name + '</td>';
            txt = '<span class="imp-hs-muted">' + __impHsShort(Math.abs(v.gap)) + '</span>';
            if (v.rate == null || v.myRate == null) txt += ' <span class="imp-hs-muted">· rythme inconnu</span>';
            else if (v.eta != null) txt += side === 'ahead'
                ? ' <b class="imp-hs-good">↗ ' + __impHsEta(v.eta) + '</b>'
                : ' <b class="imp-hs-bad">⚠ ' + __impHsEta(v.eta) + '</b>';
            else txt += side === 'ahead' ? ' <span class="imp-hs-muted">s’éloigne</span>' : ' <span class="imp-hs-muted">distancé</span>';
            var tip = side === 'ahead'
                ? (v.eta != null ? 'Au rythme des 7 derniers jours, tu le dépasses dans ' + __impHsEta(v.eta) : 'Au rythme actuel, tu ne le rattrapes pas')
                : (v.eta != null ? 'Au rythme des 7 derniers jours, il te dépasse dans ' + __impHsEta(v.eta) : 'Au rythme actuel, il ne te rattrape pas');
            if (v.rate != null) tip += ' (toi ' + __impHsSigned(v.myRate, true) + '/j, lui ' + __impHsSigned(v.rate, true) + '/j)';
            return '<td title="' + __impEsc(tip) + '">' + name + '<br>' + txt + '</td>';
        }

        function __impHsDelta(d, key, short) {
            if (!d) return '<td class="imp-hs-muted">—</td>';
            var n = d[key], cls = (n > 0 ? 'imp-hs-good' : n < 0 ? 'imp-hs-bad' : 'imp-hs-muted');
            var tip = d.partial ? ' title="Depuis le premier relevé (' + __impHsDate(d.from, true) + ')"' : '';
            var txt = key === 'rank' ? (n > 0 ? '▲ ' + n : n < 0 ? '▼ ' + (-n) : '=') : __impHsSigned(n, short);
            return '<td class="' + cls + (d.partial ? ' imp-hs-partial' : '') + '"' + tip + '>' + txt + (d.partial ? '*' : '') + '</td>';
        }

        function __impHsRecap(store, ui, now, S) {
            var types = IkaTools.EmpireData.Highscore.types(__impHsIsAlly(store) ? 'ally' : 'player');
            var col = {};
            if (S.multi) S.list.forEach(function(s) { col[s.cat] = s.color; });
            var rows = types.map(function(t) {
                var type = t[0], lab = store.labels[type] || t[1], st = __impHsStats(store, type, now);
                var on = ui.cats.indexOf(type) >= 0;
                var sw = on && S.multi && col[type] ? '<span class="imp-hs-sw" style="background:' + col[type] + '"></span>' : '';
                var head = '<td class="imp-hs-cat-cell"><label><input type="checkbox" class="imp-hs-cat" data-type="' + type + '"' + (on ? ' checked' : '') + '> ' + sw + __impEsc(lab) + '</label></td>';
                if (!st) return '<tr class="imp-hs-row imp-hs-never' + (on ? ' on' : '') + '">' + head + '<td colspan="10" class="imp-hs-muted">jamais relevé</td></tr>';
                return '<tr class="imp-hs-row' + (on ? ' on' : '') + '">' + head +
                    '<td class="imp-hs-num"><b>' + __impFmt(st.rank) + '</b></td>' +
                    __impHsDelta(st.d1, 'rank') + __impHsDelta(st.d7, 'rank') +
                    '<td class="imp-hs-num" title="' + __impFmt(st.score) + '">' + __impHsShort(st.score) + '</td>' +
                    __impHsDelta(st.d1, 'score', true) + __impHsDelta(st.d7, 'score', true) + __impHsDelta(st.d30, 'score', true) +
                    __impHsVsCell(store, 'ahead', st.ahead) + __impHsVsCell(store, 'behind', st.behind) +
                    '<td class="' + (st.age > 1440 ? 'imp-hs-stale' : 'imp-hs-muted') + '">' + __impHsAge(st.age) + '</td></tr>';
            });
            return '<table class="imp-hs-table"><thead><tr><th>Classement</th><th>Rang</th><th>24 h</th><th>7 j</th>' +
                   '<th>Points</th><th>24 h</th><th>7 j</th><th>30 j</th><th>' + (__impHsIsAlly(store) ? 'Devant nous' : 'Devant moi') + '</th><th>' +
                   (__impHsIsAlly(store) ? 'Derrière nous' : 'Derrière moi') + '</th><th>Relevé</th></tr></thead><tbody>' +
                   rows.join('') + '</tbody></table>';
        }

        function __impHsRivals(store, ui, now) {
            var type = ui.cats[0], me = store.me;
            var lab = __impEsc(store.labels[type] || type);
            var ids = store.pinned.slice();
            if (ui.ally && me && me.allyId) $.each(store.players, function(id, p) { if (p.ai === me.allyId && id !== me.id && ids.indexOf(id) < 0) ids.push(id); });
            if (!ids.length) return '';
            var rows = ids.map(function(id) {
                var v = __impHsVersus(store, type, id, now);
                var pinned = store.pinned.indexOf(id) >= 0;
                var name = __impHsPlayerName(store, id) + (pinned ? '' : ' <span class="imp-hs-muted">(alliance)</span>');
                if (!v) {
                    var onPage = (store.pages[type] && store.pages[type].r || []).some(function(r) { return r[1] === id; });
                    return '<tr><td>' + name + '</td><td colspan="5" class="imp-hs-muted">' + (onPage ? 'suivi à partir du prochain relevé'
                           : 'pas de relevé dans ce classement' + (__impHsIsAlly(store) ? '' : ' (visible seulement à ±25 rangs de toi)')) + '</td></tr>';
                }
                var cross = v.eta == null ? '<span class="imp-hs-muted">' + (v.rate == null || v.myRate == null ? 'rythme inconnu' : v.gap > 0 ? 's’éloigne' : 'ne te rattrape pas') + '</span>'
                          : v.gap > 0 ? '<b class="imp-hs-good">tu le dépasses ' + __impHsEta(v.eta) + '</b>'
                          : '<b class="imp-hs-bad">il te dépasse ' + __impHsEta(v.eta) + '</b>';
                return '<tr><td>' + name + '</td><td class="imp-hs-num">' + __impFmt(v.rank) + '</td><td class="imp-hs-num">' + __impHsShort(v.score) +
                       '</td><td class="imp-hs-num ' + (v.gap > 0 ? 'imp-hs-bad' : 'imp-hs-good') + '">' + __impHsSigned(-v.gap, true) +
                       '</td><td class="imp-hs-num">' + (v.rate == null ? '—' : __impHsSigned(v.rate, true) + '/j') + '</td><td>' + cross + '</td></tr>';
            });
            return '<div class="imp-hs-sub">' + (__impHsIsAlly(store) ? 'Alliances suivies' : 'Rivaux et alliance') + ' · ' + lab + '</div>' +
                   '<table class="imp-hs-table imp-hs-rivals"><thead><tr><th>' + (__impHsIsAlly(store) ? 'Alliance' : 'Joueur') + '</th><th>Rang</th><th>Points</th><th>Mon écart</th><th>Rythme</th><th>Croisement</th></tr></thead><tbody>' +
                   rows.join('') + '</tbody></table>';
        }

        function __impHsControls(store, ui, S) {
            var btn = function(cls, attr, val, cur, txt) {
                return '<a href="javascript:void(0)" class="imp-hs-btn ' + cls + (val === cur ? ' on' : '') + '" ' + attr + '="' + val + '">' + txt + '</a>';
            };
            var o = '<div class="imp-hs-ctrl">';
            o += '<span class="imp-hs-grp">' + btn('imp-hs-mode', 'data-mode', 'points', ui.mode, ui.cats.length > 1 ? 'Indice 100' : 'Points') + btn('imp-hs-mode', 'data-mode', 'rank', ui.mode, 'Rang') + '</span>';
            o += '<span class="imp-hs-grp">' + __IMP_HS_PERIODS.map(function(p) { return btn('imp-hs-period', 'data-p', p[0], ui.period, p[1]); }).join('') + '</span>';
            o += '<label class="imp-hs-grp"><input type="checkbox" class="imp-hs-trend"' + (ui.trend ? ' checked' : '') + '> Tendance</label>';
            // joueurs
            o += '<span class="imp-hs-grp imp-hs-players"><span class="imp-hs-chip on imp-hs-me">' + __impEsc(__impHsMeLabel(store)) + '</span>';
            store.pinned.forEach(function(id) {
                var p = store.players[id] || {}, on = ui.hidden.indexOf(id) < 0;
                o += '<span class="imp-hs-chip' + (on ? ' on' : '') + '"><a href="javascript:void(0)" class="imp-hs-toggle" data-id="' + id + '">' + __impEsc(p.n || id) +
                     '</a><a href="javascript:void(0)" class="imp-hs-unpin" data-id="' + id + '" title="Ne plus suivre">×</a></span>';
            });
            if (store.me && store.me.allyId) {
                o += '<a href="javascript:void(0)" class="imp-hs-chip imp-hs-ally' + (ui.ally ? ' on' : '') + '">Alliance ' + __impEsc(store.me.allyTag || '') + '</a>';
            }
            // choix d'un rival parmi la dernière page lue du premier classement coché
            var page = store.pages[ui.cats[0]] || store.pages.score, opts = '';
            if (page) page.r.forEach(function(r) {
                if (store.me && r[1] === store.me.id) return;
                if (store.pinned.indexOf(r[1]) >= 0) return;
                var p = store.players[r[1]] || {};
                opts += '<option value="' + r[1] + '">' + r[0] + ' · ' + __impEsc(p.n || r[1]) + (p.a ? ' [' + __impEsc(p.a) + ']' : '') + '</option>';
            });
            if (opts) o += '<select class="imp-hs-pin"><option value="">+ Épingler ' + (__impHsIsAlly(store) ? 'une alliance' : 'un rival') + '…</option>' + opts + '</select>';
            o += '</span></div>';
            return o;
        }

        function __impHsTitle(store, ui, S) {
            var labs = ui.cats.map(function(c) { return store.labels[c] || c; });
            var what = ui.mode === 'rank' ? 'Rang' : S.index ? 'Points en indice (100 = début de la période)' : 'Points';
            return what + ' · ' + __impEsc(labs.join(', ')) + (ui.mode === 'rank' ? ' <span class="imp-hs-muted">(1er en haut)</span>' : '');
        }

        function __impHsHover(evt) {
            var C = __impHsChart, svg = evt.currentTarget.ownerSVGElement || evt.currentTarget;
            if (!C) return;
            var rect = svg.getBoundingClientRect(), sx = (evt.clientX - rect.left) * C.W / rect.width;
            var t = C.tMin + (sx - C.L) / C.pw * (C.tEnd - C.tMin), best = null;
            C.S.list.forEach(function(s) { s.pts.forEach(function(p) { if (best == null || Math.abs(p[0] - t) < Math.abs(best - t)) best = p[0]; }); });
            var $svg = $(svg), $tip = $svg.closest('.imp-hs-chartbox').find('.imp-hs-tip');
            if (best == null) return;
            var xx = C.x(best);
            $svg.find('.imp-hs-cross').attr({ x1: xx, x2: xx }).show();
            var dots = '', lines = [];
            C.S.list.forEach(function(s) {
                var p = __impHsAt(s.pts, best);
                if (!p) return;
                var raw = __impHsAt(s.raw, best);
                dots += '<circle cx="' + C.x(p[0]).toFixed(1) + '" cy="' + C.y(p[1]).toFixed(1) + '" r="4.5" fill="' + s.color + '" stroke="#FAF3D7" stroke-width="2"/>';
                lines.push({ v: p[1], h: '<div><span class="imp-hs-sw" style="background:' + s.color + '"></span>' + __impEsc(s.label) + ' : <b>' +
                    (C.S.mode === 'rank' ? __impFmt(p[1]) + 'e' : C.S.index ? C.fmtV(p[1]) : __impFmt(p[1])) + '</b>' +
                    (raw ? ' <span class="imp-hs-muted">(' + (C.S.mode === 'rank' ? __impHsShort(raw[2]) + ' pts' : raw[1] + 'e') + ')</span>' : '') + '</div>' });
            });
            lines.sort(function(a, b) { return C.S.mode === 'rank' ? a.v - b.v : b.v - a.v; });
            svg.querySelector('.imp-hs-hdots').innerHTML = dots;
            $tip.html('<div class="imp-hs-tipd">' + __impHsDate(best, true) + '</div>' + lines.map(function(l) { return l.h; }).join('')).show();
            var px = xx / C.W * rect.width, bw = $tip.outerWidth();
            $tip.css({ left: (px + 14 + bw > rect.width ? px - 14 - bw : px + 14) + 'px', top: '10px' });
        }

        function __impHsInjectCSS() {
            if (document.getElementById('imp-hs-css')) return;
            var css =
              '#ImperatorOverviewClassementTable td{padding:0;border:none;background:none;}' +
              '.imp-hs-wrap{font-family:sans-serif;color:#5A3E1B;padding:10px;font-size:12px;}' +
              '.imp-hs-head{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:8px;}' +
              '.imp-hs-head h3{font-size:14px;font-weight:600;margin:0;}' +
              '.imp-hs-muted{color:#8A6D39;font-weight:normal;} .imp-hs-stale{color:#B5651D;}' +
              '.imp-hs-good{color:#1E7B34;} .imp-hs-bad{color:#B3261E;}' +
              '.imp-hs-btn{display:inline-block;padding:2px 8px;border:1px solid #C9A86A;background:#F8E7B3;color:#5A3E1B !important;text-decoration:none !important;border-radius:3px;margin-right:-1px;}' +
              '.imp-hs-btn.on{background:#8A6D39;color:#FFF8E1 !important;}' +
              '.imp-hs-action{font-weight:600;}' +
              '.imp-hs-ctrl{display:flex;align-items:center;gap:14px;flex-wrap:wrap;margin:10px 0 6px;}' +
              '.imp-hs-grp{display:inline-flex;align-items:center;gap:4px;}' +
              '.imp-hs-chip{display:inline-flex;align-items:center;gap:4px;padding:1px 8px;border:1px solid #C9A86A;border-radius:10px;color:#8A6D39 !important;text-decoration:none !important;background:#FAF3D7;}' +
              '.imp-hs-chip.on{background:#F3DFA6;color:#5A3E1B !important;} .imp-hs-chip a{color:inherit !important;text-decoration:none !important;}' +
              '.imp-hs-unpin{font-weight:bold;opacity:.6;} .imp-hs-unpin:hover{opacity:1;}' +
              '.imp-hs-pin{font-size:11px;max-width:220px;}' +
              '.imp-hs-table{border-collapse:collapse;width:100%;margin-top:4px;}' +
              '.imp-hs-table th{font-size:11px;font-weight:600;text-align:left;padding:3px 6px;border-bottom:1px solid #C9A86A;background:#F3DFA6;}' +
              '.imp-hs-table td{padding:3px 6px !important;border-bottom:1px solid #EADFBE !important;vertical-align:middle;}' +
              '.imp-hs-row:hover td{background:#F8EDC8 !important;} .imp-hs-row.on td{background:#F6E6B4 !important;}' +
              '.imp-hs-partial{font-style:italic;} .imp-hs-never td{opacity:.7;} .imp-hs-num{text-align:right;white-space:nowrap;}' +
              '.imp-hs-cat-cell label{cursor:pointer;white-space:nowrap;}' +
              '.imp-hs-sw{display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:4px;vertical-align:-1px;}' +
              '.imp-hs-chartbox{position:relative;background:#FDF8E4;border:1px solid #E4D3A5;border-radius:4px;padding:6px 4px 2px;margin-top:4px;}' +
              '.imp-hs-ctitle{font-size:12px;font-weight:600;padding:0 6px 4px;}' +
              '.imp-hs-grid{stroke:#E9DDB8;stroke-width:1;} .imp-hs-axl{stroke:#B89B62;stroke-width:1;}' +
              '.imp-hs-base{stroke:#8A6D39;stroke-width:1;stroke-dasharray:3 3;}' +
              '.imp-hs-ax{font-size:11px;fill:#8A6D39;} .imp-hs-end{font-size:11px;fill:#5A3E1B;}' +
              '.imp-hs-trend{stroke-width:1.5;stroke-dasharray:5 4;opacity:.75;}' +
              '.imp-hs-future{fill:#F3E7C2;opacity:.55;}' +
              '.imp-hs-dot{stroke:#FDF8E4;stroke-width:2;}' +
              '.imp-hs-cross{stroke:#8A6D39;stroke-width:1;}' +
              '.imp-hs-tip{position:absolute;display:none;pointer-events:none;background:#FFFBEA;border:1px solid #C9A86A;border-radius:4px;padding:6px 8px;font-size:11px;box-shadow:0 2px 6px rgba(90,62,27,.25);white-space:nowrap;z-index:5;}' +
              '.imp-hs-tipd{font-weight:600;margin-bottom:3px;}' +
              '.imp-hs-legend{display:flex;flex-wrap:wrap;gap:4px 14px;padding:4px 8px 6px;font-size:11px;}' +
              '.imp-hs-leg{display:inline-flex;align-items:center;gap:4px;}' +
              '.imp-hs-empty{padding:40px 10px;text-align:center;color:#8A6D39;}' +
              '.imp-hs-sub{font-size:12px;font-weight:600;margin-top:12px;}' +
              '.imp-hs-cols{display:grid;grid-template-columns:1fr;gap:6px;}' +
              '.imp-hs-foot{font-size:11px;color:#8A6D39;margin-top:10px;padding-top:8px;border-top:1px solid #E4D3A5;line-height:1.5;}' +
              '.imp-hs-banner{margin:4px 0 8px;padding:5px 8px;background:#FFF4CF;border:1px solid #E0C27A;border-radius:3px;font-size:11px;color:#5A3E1B;}' +
              '.imp-hs-banner a{font-weight:bold;cursor:pointer;}';
            var st = document.createElement('style'); st.id = 'imp-hs-css'; st.textContent = css;
            document.head.appendChild(st);
        }

        function __impHsDownloadCsv() {
            var txt = IkaTools.EmpireData.Highscore.csv();
            var d = new Date(), z = function(n) { return (n < 10 ? '0' : '') + n; };
            var a = document.createElement('a');
            a.href = URL.createObjectURL(new Blob([txt], { type: 'text/csv;charset=utf-8' }));
            a.download = 'imperator_classements_' + d.getFullYear() + '-' + z(d.getMonth() + 1) + '-' + z(d.getDate()) + '.csv';
            document.body.appendChild(a); a.click();
            setTimeout(function() { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
        }

        var __impHsDelegated = false;
        function __impHsInitDelegation() {
            if (__impHsDelegated) return;
            __impHsDelegated = true;
            var H = function() { return IkaTools.EmpireData.Highscore; };
            function change(f) {
                var scope = __impHsScope(), store = H().get(scope), ui = __impHsUi(store);
                f(ui, store);
                H().saveUi(ui, scope);
                if (window.__impClassementRedraw) window.__impClassementRedraw();
            }
            $(document)
              .on('change', '.imp-hs-cat', function() {
                  var type = $(this).attr('data-type'), on = this.checked;
                  change(function(ui) {
                      var i = ui.cats.indexOf(type);
                      if (on && i < 0) { if (ui.cats.length >= __IMP_HS_PALETTE.length) return; ui.cats.push(type); }
                      if (!on && i >= 0 && ui.cats.length > 1) ui.cats.splice(i, 1);
                  });
              })
              .on('click', '.imp-hs-mode', function() { var m = $(this).attr('data-mode'); change(function(ui) { ui.mode = m; }); })
              .on('click', '.imp-hs-period', function() { var p = $(this).attr('data-p'); change(function(ui) { ui.period = p; }); })
              .on('change', '.imp-hs-trend', function() { var on = this.checked; change(function(ui) { ui.trend = on; }); })
              .on('click', '.imp-hs-ally', function() { change(function(ui) { ui.ally = !ui.ally; }); })
              .on('click', '.imp-hs-toggle', function() {
                  var id = $(this).attr('data-id');
                  change(function(ui) { var i = ui.hidden.indexOf(id); if (i < 0) ui.hidden.push(id); else ui.hidden.splice(i, 1); });
              })
              .on('click', '.imp-hs-unpin', function() { H().setPinned($(this).attr('data-id'), false, __impHsScope()); })
              .on('change', '.imp-hs-pin', function() { var v = $(this).val(); if (v) H().setPinned(v, true, __impHsScope()); })
              .on('click', '.imp-hs-scope', function() {   // v3.30 : joueur / alliance
                  var sc = $(this).attr('data-scope'), st = H().get(), ui = __impHsUi(st);
                  ui.scope = sc; H().saveUi(ui);
                  if (window.__impClassementRedraw) window.__impClassementRedraw();
              })
              .on('click', '.imp-hs-csv', __impHsDownloadCsv)
              .on('click', '.imp-hs-fetch', function() {
                  var $p = $('.imp-hs-progress');
                  var started = H().fetchAll(function(done, total, type, ok) {
                      $('.imp-hs-progress').text('Relevé ' + done + ' / ' + total + '…' + (ok ? '' : ' (échec : ' + type + ')'));
                  }, function(r) {
                      window.__impHsLastFetch = r.stopped ? 'Relevé interrompu : le jeu n’a pas renvoyé de classement.'
                          : r.total ? r.ok + ' classement(s) relevé(s).' : 'Tout est déjà à jour (relevés de moins de 30 min).';
                      // v3.31 : le jeu a affiché ses pages de classement par-dessus ; on revient à l'onglet.
                      setTimeout(function() { try { impPopup(); if (window.ImperatorOpenClassement) window.ImperatorOpenClassement(); } catch (e) {} }, 800);
                      if (window.__impClassementRedraw) window.__impClassementRedraw();
                  });
                  if (started) { $(this).addClass('on'); $p.text('Relevé en cours…'); }
              })
              .on('mousemove', '.imp-hs-hit', __impHsHover)
              .on('mouseleave', '.imp-hs-hit', function() {
                  var svg = this.ownerSVGElement;
                  $(svg).find('.imp-hs-cross').hide(); $(svg).find('.imp-hs-hdots').empty();
                  $(svg).closest('.imp-hs-chartbox').find('.imp-hs-tip').hide();
              });
        }

        function __impHsContent() {
            var H = IkaTools.EmpireData.Highscore, scope = __impHsScope(), store = H.get(scope), ui = __impHsUi(store);
            var TYPES = H.types(scope), ally = scope === 'ally';
            var now = Math.round(Date.now() / 60000);
            var S = __impHsSeries(store, ui, now);
            store.ui = ui;   // couleurs attribuées, gardées pour la prochaine fois
            var busy = H.isFetching(), last = null, n = 0;
            if (store.me) TYPES.forEach(function(t) {
                var pts = store.series[t[0]] && store.series[t[0]][store.me.id];
                if (pts && pts.length) { n++; last = Math.max(last || 0, pts[pts.length - 1][0]); }
            });
            var scopeBtn = function(v, txt) { return '<a href="javascript:void(0)" class="imp-hs-btn imp-hs-scope' + (scope === v ? ' on' : '') + '" data-scope="' + v + '">' + txt + '</a>'; };
            var members = ally && store.me ? (function() {
                var pts = store.series.score && store.series.score[store.me.id], lp = pts && pts[pts.length - 1];
                var m = (lp && lp[3] != null) ? lp[3] : store.me.members;
                return m != null ? ' <span class="imp-hs-muted">(' + m + ' membres)</span>' : '';
            })() : '';
            var head = '<div class="imp-hs-head"><span class="imp-hs-grp">' + scopeBtn('player', 'Joueur') + scopeBtn('ally', 'Alliance') + '</span>' +
                '<h3>' + (ally ? 'Classements de l’alliance' : 'Classements') + (store.me ? ' · ' + __impEsc(store.me.name) : '') + members + '</h3>' +
                '<span class="imp-hs-muted">' + n + ' / ' + TYPES.length + ' relevés' + (last ? ' · dernier ' + __impHsAge(now - last) : '') + '</span>' +
                '<a href="javascript:void(0)" class="imp-hs-btn imp-hs-action imp-hs-fetch' + (busy ? ' on' : '') + '" title="Le jeu affiche tour à tour chaque page de classement (joueur puis alliance), comme si tu changeais toi-même la liste ; l’onglet revient à la fin.">⟳ Tout relever</a>' +
                '<span class="imp-hs-progress imp-hs-muted">' + (busy ? 'Relevé ' + busy.done + ' / ' + busy.total + '…' : __impEsc(window.__impHsLastFetch || '')) + '</span>' +
                '<a href="javascript:void(0)" class="imp-hs-btn imp-hs-csv" style="margin-left:auto">⤓ Export CSV</a></div>';
            if (!store.me) {
                return '<tbody><tr><td><div class="imp-hs-wrap">' + head +
                    '<div class="imp-hs-empty">Aucun classement ' + (ally ? 'd’alliance ' : '') + 'relevé pour l’instant.<br>Clique sur « Tout relever », ou ouvre le ' +
                    (ally ? 'Classement de l’alliance' : 'Classement') + ' dans le jeu : chaque page vue est enregistrée.</div></div></td></tr></tbody>';
            }
            return '<tbody><tr><td><div class="imp-hs-wrap">' + head +
                __impHsRecap(store, ui, now, S) +
                __impHsControls(store, ui, S) +
                '<div class="imp-hs-chartbox"><div class="imp-hs-ctitle">' + __impHsTitle(store, ui, S) + '</div>' +
                __impHsChartSvg(S) + __impHsLegend(S) + '<div class="imp-hs-tip"></div></div>' +
                __impHsRivals(store, ui, now) +
                '<div class="imp-hs-foot">Coche jusqu’à 8 classements dans le tableau pour les comparer : à plusieurs, les points passent en indice (100 = premier relevé de la période). ' +
                'Tendance : droite des moindres carrés sur la période, prolongée en pointillés. * : depuis le premier relevé, l’historique étant plus court. Devant / derrière moi : écart et délai de croisement au rythme des 7 derniers jours (↗ tu le dépasses, ⚠ il te dépasse). ' +
                '« Tout relever » fait afficher par le jeu, l’une après l’autre, les pages de classement à mettre à jour (joueur puis alliance) ; l’onglet revient à la fin. Le jeu ne montre que 50 joueurs autour de ton rang : un rival plus loin n’est pas relevé. Voisins gardés 30 jours ; toi, tes rivaux et ton alliance, sans limite (1 point par jour au-delà de 30 jours).</div>' +
                '</div></td></tr></tbody>';
        }

        function makeClassementTab() {
            __impHsInjectCSS();
            __impHsInitDelegation();
            var tab = new Tab('classement', 'Classement', $(
                '<div class="imperator_overview">' +
                '<table class="overview" id="ImperatorOverviewClassementTable"/>' +
                '</div>'),
                'ImperatorOverviewClassementTable',
                function() {
                    window.__impClassementRedraw = function() { tab.maybeRedraw(true); };
                    try { IkaTools.EmpireData.Highscore.registerChangedHandler(function() { tab.maybeRedraw(true); }); } catch (e) {}
                },
                __impHsContent);
            return tab.getTab();
        }

        // Bandeau dans la fenêtre Classement du jeu : relevé enregistré + lien vers l'onglet.
        function __impInstallHighscoreBanner() {
            try {
                IkaTools.EmpireData.Highscore.registerChangedHandler(function(info) {
                    if (!info || !info.type || IkaTools.EmpireData.Highscore.isFetching()) return;
                    setTimeout(function() {
                        var $c = $(info.scope === 'ally' ? '#tab_highscoreAlly .content' : '#tab_highscore .content').first();
                        if (!$c.length) return;
                        __impHsInjectCSS();
                        $c.find('.imp-hs-banner').remove();
                        var store = IkaTools.EmpireData.Highscore.get(info.scope), now = Math.round(Date.now() / 60000);
                        var st = info.own ? __impHsStats(store, info.type, now) : null, txt = '';
                        if (st) {
                            txt = 'rang ' + __impFmt(st.rank) + (st.d1 && st.d1.rank ? (st.d1.rank > 0 ? ' (▲ ' + st.d1.rank : ' (▼ ' + (-st.d1.rank)) + ' en 24 h)' : '');
                            if (st.ahead && st.ahead.v && st.ahead.v.eta != null) txt += ' · dépassement du suivant ' + __impHsEta(st.ahead.v.eta);
                        } else txt = info.scope === 'ally' ? 'ton alliance n’est pas sur cette page'
                                   : info.added ? info.added + ' joueur(s) suivi(s) relevé(s)' : 'aucun joueur suivi sur cette page';
                        var $b = $('<div class="imp-hs-banner">📈 Imperator : ' + __impEsc(info.label || info.type) + ' enregistré — ' + txt +
                                   ' · <a class="imp-hs-open">Voir l’évolution</a></div>');
                        $b.find('.imp-hs-open').on('click', function() {
                            var H = IkaTools.EmpireData.Highscore, s = H.get(info.scope), ui = __impHsUi(s);
                            if (ui.cats.indexOf(info.type) < 0) ui.cats = [info.type];
                            H.saveUi(ui, info.scope);
                            var pu = __impHsUi(H.get()); pu.scope = info.scope; H.saveUi(pu);
                            impPopup();
                            if (window.ImperatorOpenClassement) window.ImperatorOpenClassement();
                        });
                        $c.prepend($b);
                    }, 700);
                });
            } catch (e) {}
        }
        /* ===== FIN Onglet Classement ===== */

