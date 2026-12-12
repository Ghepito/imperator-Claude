
            var CivilizationData = function CivilizationData() {
                this._ikaToolsType = 'civilizationData';

                this.research = {};
                this.government = 'ikakratie';
                this.movements = {};
                this.premiumFeatures = {};
                this.goldData = {
                    current:0, revenue:0, gods:0, scientists:0,
                    upkeep:0, premium:0, net:0,
                    currentUpdated:0, incomeUpdated:0
                };
                // v2.07 : données du Sanctuaire divin (faveur totale + horodatage).
                // Les affectations dieu<->ville sont stockées sur chaque objet City
                // (city.worshipGodId / city.worshipGodName), qui persistent via le reviver.
                this.shrineData = { favor: 0, updated: 0 };
            }

            $.extend(CivilizationData.prototype, {
                _startMovementTimers: function _startMovementTimers() {
                    $.each(this.movements, function updateMovementsOnLoad(id, movement) {
                        if (movement._updateAndStartTimer()) {
                            delete this.movements[id];
                        }
                    }.bind(this));
                    this._purgeStaleMovements(); // v2.16
                },
                // v2.16 : retire un mouvement SANS effet de bord (pas de re-crédit d'unités ni de ressources)
                _dropMovement: function dropMovement(movementId, changedAccumulator) {
                    var movement = this.movements[movementId];
                    if (!movement) return;
                    try { movement._cancelTimer(); } catch (e) {}
                    delete this.movements[movementId];
                    if (changedAccumulator) {
                        changedAccumulator.push({
                            movement: movement,
                            type: Constants.Movements.EventType.CANCELLED,
                        });
                    }
                },
                // v3.19 : le serveur vient de donner les ressources de cette ville (v3.17). Il a déjà
                // crédité tout ce qui y est arrivé : un transport (ou un retour de pillage) dont l'heure
                // est passée est retiré SANS nouveau crédit. Sinon on voyait, jusqu'au déclenchement de
                // la minuterie (retardée quand l'onglet est en arrière-plan), le crédit ET le transport
                // en cours, puis un second crédit.
                _settleArrivalsCountedByServer: function settleArrivalsCountedByServer(cityId, changedAccumulator) {
                    if (!cityId) return 0;
                    var now = View.gameTimeNow(), settled = [];
                    $.each(this.movements, function(id, mv) {
                        try {
                            if (!mv || mv._etaUnknown || mv.stage == Constants.Movements.Stage.LOADING) return;
                            var t = mv.completionTime;
                            if (typeof t !== 'number' || !isFinite(t) || t > now) return;
                            if (!mv._isFinalStage()) return;
                            var credited = null;
                            if (mv.stage == Constants.Movements.Stage.EN_ROUTE &&
                                mv.mission == Constants.Movements.Mission.TRANSPORT) credited = mv.targetCityId;
                            if (mv.stage == Constants.Movements.Stage.RETURNING &&
                                mv.mission == Constants.Movements.Mission.PLUNDER) credited = mv.originCityId;
                            if (credited != null && credited == cityId) settled.push(id);
                        } catch (e) {}
                    });
                    for (var i = 0; i < settled.length; i++) {
                        var mv = this.movements[settled[i]];
                        // Les troupes d'un retour de pillage ne sont pas dans les ressources : elles restent recréditées.
                        if (mv && mv.mission == Constants.Movements.Mission.PLUNDER && mv.units) {
                            try { var c = mv.getOriginCity(); if (c && c.isOwn()) { c.getMilitary()._increment(mv.units); } } catch (e) {}
                        }
                        this._dropMovement(settled[i], changedAccumulator);
                    }
                    if (settled.length) {
                        console.log('[Imperator] ' + settled.length + ' arrivée(s) déjà comptée(s) par le serveur : ' +
                                    'transport retiré sans nouveau crédit');
                    }
                    return settled.length;
                },
                // v2.16 : purge des mouvements périmés (reliquats). Silencieuse : appelée aussi
                // pendant un rendu, elle ne déclenche pas d'événement (évite un redessin en boucle).
                _purgeStaleMovements: function purgeStaleMovements() {
                    var now = View.gameTimeNow(), stale = [];
                    $.each(this.movements, function(id, mv) {
                        try { if (!mv || !mv._isStale || mv._isStale(now)) stale.push(id); }
                        catch (e) { stale.push(id); }
                    });
                    if (!stale.length) return 0;
                    for (var i = 0; i < stale.length; i++) this._dropMovement(stale[i], null);
                    console.log('[Imperator] ' + stale.length + ' mouvement(s) périmé(s) retiré(s)');
                    empireData.saveAsync();
                    return stale.length;
                },
                _updateGovernment: function updateGovernment(government, changedAccumulator) {
                    if (this.government != government) {
                        changedAccumulator.push({
                            type: Constants.CivilizationData.GOVERNMENT,
                            government: government,
                        });

                    }
                    this.government = government;
                },
                _updateResearch: function updateResearch(researchId, level, changedAccumulator) {
                    var oldResearch = this.research[researchId];
                    if (!oldResearch || oldResearch.level != level) {
                        changedAccumulator.push({
                            type: Constants.CivilizationData.RESEARCH,
                            id: researchId,
                            level: level,
                        });
                    }
                    this.research[researchId] = { level: level };
                },
                _updateMovement: function updateMovement(movement, changedAccumulator) {
                    var existing = this.movements[movement.getId()];
                    if (existing) {
                        existing._cancelTimer();
                    }
                    this.movements[movement.getId()] = movement;
                    movement._updateAndStartTimer();
                    if (!existing || (movement.getCompletionTime() != existing.getCompletionTime())) {
                        changedAccumulator.push({
                            movement: movement,
                            type: Constants.Movements.EventType.DATA_UPDATED,
                        });
                    }
                },
                // v3.32 : paramètres de trajet lus dans le formulaire d'envoi (formule du jeu)
                _updateTransportParams: function updateTransportParams(cityId, cfg) {
                    var tp = this.transportParams || { archive: {} };
                    if (!tp.archive) tp.archive = {};
                    if (cfg.worldBonus > 0) tp.worldBonus = cfg.worldBonus;
                    if (cfg.governmentBonus > 0) tp.governmentBonus = cfg.governmentBonus;
                    if (cfg.fleetJourneyTime > 0) tp.fleetJourneyTime = cfg.fleetJourneyTime;
                    if (cfg.minimum >= 0) tp.minimum = cfg.minimum;
                    if (cfg.baseSpeed > 0) tp.transporterSpeed = cfg.baseSpeed;
                    if (cityId != null && cfg.archiveBonus > 0) tp.archive[cityId] = cfg.archiveBonus;
                    tp.readAt = Date.now();
                    this.transportParams = tp;
                },
                // v3.32 : état de Poséidon (effet 0..1, fin en heure du jeu ou null si inconnue).
                // Applique la fin du miracle aux transports partis avec son bonus.
                _updatePoseidon: function updatePoseidon(effect, until, changedAccumulator) {
                    var now = View.gameTimeNow();
                    if (until === undefined) until = null;
                    var prev = this.poseidon;
                    // Le formulaire donne l'effet sans la fin : on garde la fin connue (Temple)
                    if (effect > 0 && until === null && prev && prev.effect > 0 && prev.until > now) until = prev.until;
                    this.poseidon = { effect: effect > 0 ? effect : 0, until: effect > 0 ? until : now, updated: Date.now() };
                    var end = effect > 0 ? until : now;
                    if (end === null) return 0;
                    var n = 0;
                    $.each(this.movements, function(id, mv) {
                        try {
                            if (mv && mv._setPoseidonEnd && mv._setPoseidonEnd(end)) {
                                n++;
                                if (changedAccumulator) changedAccumulator.push({
                                    movement: mv, type: Constants.Movements.EventType.DATA_UPDATED });
                            }
                        } catch (e) {}
                    });
                    if (n) console.log('[Imperator] Poséidon : ' + n + ' transport(s) recalculé(s)');
                    return n;
                },
                _removeMovement: function removeMovement(movementId, changedAccumulator) {
                    var movement = this.movements[movementId];
                    if (movement) {
                        if (movement.stage == Constants.Movements.Stage.LOADING && movementId >= 0) {
                            var originCity = movement.getOriginCity();
                            movement._updateCity(originCity, originCity);
                        }
                        movement._cancelTimer();
                        delete this.movements[movementId];
                        changedAccumulator.push({
                            movement: movement,
                            type: Constants.Movements.EventType.CANCELLED,
                        });
                    }
                },
                _updatePremiumFeature: function updatePremiumFeature(
                changedAccumulator, feature, enabled) {
                    var currentlyEnabled = this.premiumFeatures[feature] || false;
                    if (currentlyEnabled != enabled) {
                        changedAccumulator.push({
                            type: Constants.CivilizationData.PREMIUM_FEATURE,
                            feature: feature,
                            enabled: enabled,
                        });
                    }
                    this.premiumFeatures[feature] = enabled;
                },
                hasResearched: function hasResearched(researchId) {
                    var research = this.research[researchId];
                    return research ? research.level > 0 : undefined;
                },
                getResearchLevel: function getResearchLevel(researchId) {
                    var research = this.research[researchId];
                    return research ? research.level : undefined;
                },
                getGovernment: function getGovernment() {
                    return this.government;
                },
                getMovements: function getMovements() {
                    this._purgeStaleMovements(); // v2.16
                    var movements = [];
                    $.each(this.movements, function(id, movement) {
                        movements.push(movement);
                    });
                    movements.sort(function compareMovements(m1, m2) {
                        return m1.getArrivalTime() - m2.getArrivalTime();
                    });
                    return movements;
                },
                getMovement: function getMovement(movementId) {
                    return this.movements[movementId];
                },
                isPremiumFeatureEnabled: function isPremiumFeatureEnabled(feature) {
                    return this.premiumFeatures[feature];
                },
                getGoldData: function getGoldData() {
                    if (!this.goldData) this.goldData = {current:0,revenue:0,gods:0,scientists:0,upkeep:0,premium:0,net:0,currentUpdated:0,incomeUpdated:0};
                    return this.goldData;
                },
                _updateGoldData: function _updateGoldData(upd) {
                    var gd = this.getGoldData();
                    if (upd.current    !== undefined) gd.current    = upd.current;
                    if (upd.revenue    !== undefined) gd.revenue    = upd.revenue;
                    if (upd.gods       !== undefined) gd.gods       = upd.gods;
                    if (upd.scientists !== undefined) gd.scientists = upd.scientists;
                    if (upd.upkeep     !== undefined) gd.upkeep     = upd.upkeep;
                    if (upd.premium    !== undefined) gd.premium    = upd.premium;
                    if (upd.net        !== undefined) gd.net        = upd.net;
                    if (upd.currentUpdated !== undefined) gd.currentUpdated = upd.currentUpdated;
                    if (upd.incomeUpdated  !== undefined) gd.incomeUpdated  = upd.incomeUpdated;
                    if (upd.militaryUpkeep !== undefined) gd.militaryUpkeep = upd.militaryUpkeep;   // v3.28
                    // Recalculer net si non fourni mais composants disponibles
                    if (upd.net === undefined && gd.incomeUpdated > 0) {
                        gd.net = (gd.revenue||0)+(gd.gods||0)+(gd.scientists||0)+(gd.upkeep||0)+(gd.premium||0);
                    }
                },
                // v3.5 : données lues dans une académie (valables pour tout l'empire) : coût d'un
                // chercheur pour la ville (impôt perdu + entretien), parchemin d'Athéna.
                getAcademyData: function getAcademyData() {
                    if (!this.academyData) this.academyData = { costPerScientist: 0, hasAthenaScroll: null,
                                                                isAthenaScrollActive: null, updated: 0 };
                    return this.academyData;
                },
                _updateAcademyData: function _updateAcademyData(upd) {
                    $.extend(this.getAcademyData(), upd, { updated: Date.now() });
                },
                // v3.6 : conseiller en recherches : points accumulés, points/h, coût de la prochaine
                // recherche de chaque domaine ({ name, cost }, cost 0 = maximum atteint).
                getResearchAdvisorData: function getResearchAdvisorData() {
                    if (!this.researchAdvisorData) this.researchAdvisorData = { points: 0, perHour: 0, domains: [], updated: 0 };
                    return this.researchAdvisorData;
                },
                _updateResearchAdvisorData: function _updateResearchAdvisorData(upd) {
                    $.extend(this.getResearchAdvisorData(), upd);
                },
                // v2.07 : accès aux données Sanctuaire
                getShrineData: function getShrineData() {
                    if (!this.shrineData) this.shrineData = { favor: 0, updated: 0 };
                    return this.shrineData;
                },
                _updateShrineData: function _updateShrineData(upd) {
                    var sd = this.getShrineData();
                    if (upd.favor   !== undefined) sd.favor   = upd.favor;
                    if (upd.updated !== undefined) sd.updated = upd.updated;
                    // v2.12 : bienveillance par dieu { godId: {name, graceEnd, graceText, updated} }
                    if (upd.gods        !== undefined) sd.gods        = upd.gods;
                    if (upd.godsUpdated !== undefined) sd.godsUpdated = upd.godsUpdated;
                },
            });

            // v3.32 : durée d'un trajet de navires marchands, formule du jeu (formulaire Transporter,
            // journeyDraftDurationController). p : { distance, transporterSpeed, worldBonus, governmentBonus,
            // freighterModifier, triton, archiveBonus, fleetJourneyTime, minimum }. Résultat en secondes.
            var POSEIDON_EFFECT_BY_LEVEL = [0, 0.1, 0.3, 0.5, 0.7, 1.0];
            function journeySeconds(p, poseidonEffect) {
                var fleetSpeed = Math.ceil((p.transporterSpeed || 60) * (p.worldBonus || 1) *
                                           (p.governmentBonus || 1) * (p.freighterModifier || 1)) *
                    (1 + (p.triton || 0) + (poseidonEffect || 0));
                var d = Math.ceil(p.distance * (p.fleetJourneyTime || 72000) / fleetSpeed * (p.archiveBonus || 1));
                return Math.max(d, p.minimum || 0);
            }
            // v3.32 : heure d'arrivée d'un trajet dont la vitesse dépend de Poséidon.
            // sp : { depart, dW (durée avec le Poséidon du départ), dN (sans), until (fin de Poséidon, null :
            // tout le trajet) } en ms (heure du jeu). Le bonus n'est pris qu'au départ : une fois perdu en
            // route, le reste du trajet se fait à la vitesse normale (une réactivation n'accélère pas).
            function arrivalWithPoseidon(sp) {
                if (!sp || typeof sp.depart !== 'number') return NaN;
                if (!(sp.dN > sp.dW) || sp.until === null || sp.until === undefined) return sp.depart + sp.dW;
                if (sp.until <= sp.depart) return sp.depart + sp.dN;
                var done = (sp.until - sp.depart) / sp.dW;
                if (done >= 1) return sp.depart + sp.dW;
                return Math.round(sp.until + (1 - done) * sp.dN);
            }
            function islandDistance(c1, c2) {
                if (c1[0] == c2[0] && c1[1] == c2[1]) return 0.5;   // même île (10 min de base)
                return Math.sqrt(Math.pow(c1[0] - c2[0], 2) + Math.pow(c1[1] - c2[1], 2));
            }
            // v3.32 : paramètres mémorisés au dernier formulaire d'envoi (bonus du monde, du gouvernement,
            // de l'Archive cartographique de chaque ville). null tant qu'aucun formulaire n'a été lu.
            function transportParamsFor(originCityId, c1, c2) {
                var tp = getCivilizationData().transportParams;
                if (!tp || !tp.readAt || !c1 || !c2) return null;
                var archive = (originCityId != null && tp.archive && tp.archive[originCityId]) || 1;
                return { distance: islandDistance(c1, c2), transporterSpeed: tp.transporterSpeed || 60,
                         worldBonus: tp.worldBonus || 1, governmentBonus: tp.governmentBonus || 1,
                         freighterModifier: 1, triton: 0, archiveBonus: archive,
                         fleetJourneyTime: tp.fleetJourneyTime || 72000, minimum: tp.minimum || 0 };
            }
            // v3.32 : Poséidon actif maintenant (effet, fin en heure du jeu ou null si inconnue)
            function currentPoseidon() {
                var po = getCivilizationData().poseidon;
                if (!po || !(po.effect > 0)) return { effect: 0, until: null };
                if (po.until !== null && po.until !== undefined && po.until <= View.gameTimeNow()) return { effect: 0, until: null };
                return { effect: po.effect, until: (po.until === undefined ? null : po.until) };
            }

            function calculateTravelTime(island1Coords, island2Coords, units, transporters, originCityId) {
                // v3.32 : navires marchands seuls : formule du jeu avec les bonus connus (Poséidon compris)
                var onlyTransporters = transporters && !(units && units.getCargoSize && units.getCargoSize() > 0);
                if (onlyTransporters) {
                    var p = transportParamsFor(originCityId, island1Coords, island2Coords);
                    if (p) return journeySeconds(p, currentPoseidon().effect) * Constants.Time.MILLIS_PER_SECOND;
                }
                // same island
                if (island1Coords[0] == island2Coords[0] &&
                    island1Coords[1] == island2Coords[1]) {
                    var baseTime = 10 * Constants.Time.MILLIS_PER_MINUTE;
                    var multiplier = transporters ? 60 : 80; // fastest unit
                    if (units) {
                        $.each(units.getCounts(), function applyUnitSpeed(type, count) {
                            if (count) {
                                var data = Constants.UnitData[type];
                                multiplier = Math.min(multiplier, data.speed);
                            }
                        });
                    }
                    return baseTime * 60 / multiplier;
                } else {
                    baseTime = 20 * Math.sqrt(Math.pow(island1Coords[0] - island2Coords[0], 2) +
                                              Math.pow(island1Coords[1] - island2Coords[1], 2)) *
                        Constants.Time.MILLIS_PER_MINUTE;
                    multiplier = 60; // fastest ship
                    if (units) {
                        $.each(units.getCounts(), function applyUnitSpeed(type, count) {
                            if (count) {
                                var data = Constants.UnitData[type];
                                if (!data.isArmy) {
                                    multiplier = Math.min(multiplier, data.speed);
                                }
                            }
                        });
                    }
                    return baseTime * 60 / multiplier;
                }
            }

            // v3.32 : profil de vitesse d'un transport à partir des paramètres de la formule du jeu.
            // poseidon : { effect, until } au départ (par défaut : l'état connu maintenant).
            function makeSpeedProfile(p, poseidon) {
                if (!p) return null;
                var po = poseidon || currentPoseidon();
                var ms = Constants.Time.MILLIS_PER_SECOND;
                var dN = journeySeconds(p, 0) * ms, dW = journeySeconds(p, po.effect || 0) * ms;
                return { depart: null, dW: dW, dN: dN, until: dW < dN ? (po.until === undefined ? null : po.until) : null };
            }

            function Movement(
            id, type, completionTime, mission, stage, originCityId, targetCityId,
             transports, units, resources, transportTime) {
                this._ikaToolsType = 'movement';

                if (id) {
                    this.id = id;
                    this.completionTime = completionTime;
                    this.mission = mission;
                    this.stage = stage;
                    this.originCityId = originCityId;
                    this.targetCityId = targetCityId;
                    this.units = units;
                    this.transports = transports;
                    this.resources = resources;

                    this.transportTime = transportTime;

                    this.type = type;

                    var originCity = this.getOriginCity();
                    var targetCity = this.getTargetCity();

                    if (originCity && targetCity) {
                        var originCoords = originCity.getIslandCoordinates();
                        var targetCoords = targetCity.getIslandCoordinates();

                        if (originCoords && targetCoords) {
                            this.transportTime = calculateTravelTime(
                                originCoords, targetCoords, this.units, this.transports);
                        }
                    }

                    // v3.32 : transport : profil de vitesse (Poséidon) d'après les bonus connus. Remplacé par
                    // celui, exact, du formulaire d'envoi ou d'une estimation déjà connue (Conseiller militaire).
                    if (mission == Constants.Movements.Mission.TRANSPORT && originCity && targetCity) {
                        this._speed = makeSpeedProfile(transportParamsFor(this.originCityId,
                            originCity.getIslandCoordinates(), targetCity.getIslandCoordinates()));
                        if (this._speed) this.transportTime = this._speed.dW;
                    }

                    if (!this.transportTime) {
                        this.transportTime = Number.POSITIVE_INFINITY;
                    }

                    if (this.completionTime <= new Date().getTime()) {
                        this._toNextStage();
                    }
                }
            }

            $.extend(Movement.prototype, {
                _cancelTimer: function cancelTimer() {
                    if (this.completionEvent) {
                        this.completionEvent();
                    }
                },
                _startTimer: function startTimer() {
                    var remainingTime = this.getTimeRemaining();
                    if (isFinite(remainingTime)) {
                        this.completionEvent = movementsChangedEvent().scheduleSend(
                            'Movement[' + this.id + ']',
                            remainingTime + Constants.Time.SAFE_TIME_DELTA,
                            function moveToNextStage() {
                                if (this._toNextStage()) {
                                    getCivilizationData()._removeMovement(this.id, []);
                                }
                                empireData.saveAsync();
                            }.bind(this),
                            [{
                                previousStage: this.getStage(),
                                movement: this,
                                type: this._isFinalStage() ?
                                Constants.Movements.EventType.COMPLETED :
                                Constants.Movements.EventType.STAGE_CHANGED,
                            }]);
                    }
                },
                _updateCity: function updateCity(city, originCity) {
                    var resourceChanges = [];
                    if (city) {
                        if (originCity) {
                            originCity._updateActionPointsBy(1, resourceChanges);
                        }
                        if (city.isOwn() &&
                            (this.mission == Constants.Movements.Mission.TRANSPORT ||
                             this.mission == Constants.Movements.Mission.PLUNDER)) {
                            $.each(this.resources, function updateCityResource(name, value) {
                                city._incrementResource(name, resourceChanges, value);
                            });
                        }
                        raiseResourcesChanged(resourceChanges);

                        if (this.mission == Constants.Movements.Mission.DEPLOY_ARMY ||
                            this.mission == Constants.Movements.Mission.DEPLOY_NAVY) {
                            var military = city.getMilitary();
                            military._increment(this.units);
                            raiseMilitaryChanged([{
                                military: military,
                                city: city,
                                type: 'deployment_arrived',
                            }]);
                        } else if (this.mission == Constants.Movements.Mission.PLUNDER &&
                                   this.stage == Constants.Movements.Stage.RETURNING &&
                                   city.isOwn() && this.units) {
                            // v2.25 : les troupes d'un pillage reviennent dans leur ville
                            var plMilitary = city.getMilitary();
                            plMilitary._increment(this.units);
                            raiseMilitaryChanged([{
                                military: plMilitary,
                                city: city,
                                type: 'plunder_returned',
                            }]);
                            console.log('[Imperator] Retour de pillage (' + city.getName() + ') : troupes recréditées', this.units.getCounts());
                        }
                    }
                },
                _updateAndStartTimer: function updateAndStartTimer() {
                    this._cancelTimer();
                    // v2.32 : durée du trajet inconnue : on attend l'heure réelle du Conseiller militaire
                    if (this._etaUnknown) return false;

                    if (this.completionTime <= View.gameTimeNow()) {
                        return this._toNextStage();
                    } else {
                        this._startTimer();
                    }
                },
                _toNextStage: function toNextStage() {
                    var isFinalStage = this._isFinalStage();
                    if (this.stage == Constants.Movements.Stage.LOADING) {
                        this.stage = Constants.Movements.Stage.EN_ROUTE;
                        // v2.16 : Infinity devenait null à la sauvegarde JSON -> mouvement fantôme.
                        // Trajet inconnu (cible hors empire) : on garde la fin de chargement, la purge
                        // retirera l'estimation ; le conseiller militaire donne le vrai horaire.
                        // v2.32 : une durée nulle (transport lu en chargement dans le Conseiller) est
                        // aussi inconnue : sinon la cargaison était créditée dès la fin du chargement.
                        if (this._hasSpeed()) {               // v3.32 : départ réel, Poséidon pris en compte
                            this._speed.depart = this.completionTime;
                            this.completionTime = arrivalWithPoseidon(this._speed);
                            this.transportTime = this.completionTime - this._speed.depart;
                            this._startTimer();
                        } else if (this._hasTransportTime()) {
                            this.completionTime += this.transportTime;
                            this._startTimer();
                        } else {
                            this._etaUnknown = true; // pas de minuterie : rien n'est crédité à l'aveugle
                            console.log('[Imperator] Mouvement ' + this.id + ' : chargement terminé, heure ' +
                                        'd\'arrivée en attente du Conseiller militaire');
                        }
                    } else if (this.stage == Constants.Movements.Stage.EN_ROUTE) {
                        if (isFinalStage) {
                            this._updateCity(this.getTargetCity(), this.getOriginCity());
                        }
                    } else if (this.stage == Constants.Movements.Stage.RETURNING) {
                        if (isFinalStage) {
                            var originCity = this.getOriginCity();
                            this._updateCity(originCity, originCity);
                        }
                    }
                    return isFinalStage;
                },
                _isFinalStage: function isFinalStage() {
                    if (this.stage == Constants.Movements.Stage.LOADING) {
                        return false;
                    } else if (this.stage == Constants.Movements.Stage.EN_ROUTE) {
                        if (this.mission == Constants.Movements.Mission.TRANSPORT) {
                            var city = getCity(this.targetCityId);
                            return city && city.isOwn();
                        } else if (this.mission == Constants.Movements.Mission.DEPLOY_ARMY ||
                                   this.mission == Constants.Movements.Mission.DEPLOY_NAVY) {
                            return true;
                        }
                    } else {
                        return true;
                    }
                },
                // v2.16 : mouvement périmé = date illisible, ou arrivée dépassée de plus de 10 min
                _isStale: function isStale(now) {
                    var t = this.completionTime;
                    if (t === null || t === undefined || typeof t !== 'number' || !isFinite(t)) return true;
                    if (this.stage == Constants.Movements.Stage.LOADING) return false; // passera EN_ROUTE
                    // v2.32 : arrivée inconnue : gardé 24 h (le Conseiller militaire donnera l'heure réelle)
                    if (this._etaUnknown) return t + 24 * 60 * Constants.Time.MILLIS_PER_MINUTE < (now || View.gameTimeNow());
                    return t + 10 * Constants.Time.MILLIS_PER_MINUTE < (now || View.gameTimeNow());
                },
                getId: function getId() {
                    return this.id;
                },
                getMission: function getMission() {
                    return this.mission;
                },
                getStage: function getStage() {
                    return this.stage;
                },
                getOriginCityId: function getOriginCityId() {
                    return this.originCityId;
                },
                getTargetCityId: function getTargetCityId() {
                    return this.targetCityId;
                },
                getOriginCity: function getOriginCity() {
                    return this.originCityId && getCity(this.originCityId);
                },
                getTargetCity: function getTargetCity() {
                    return this.targetCityId && getCity(this.targetCityId);
                },
                getCompletionTime: function getCompletionTime() {
                    return this.completionTime;
                },
                getTimeRemaining: function getTimeRemaining() {
                    return this.completionTime - View.gameTimeNow();
                },
                getArrivalTime: function getArrivalTime() {
                    var time = this.getCompletionTime();
                    if (this.stage == Constants.Movements.Stage.LOADING && this._hasSpeed()) {   // v3.32
                        return arrivalWithPoseidon($.extend({}, this._speed, { depart: time }));
                    }
                    if (this.stage == Constants.Movements.Stage.LOADING && this._hasTransportTime()) {
                        time += this.transportTime;
                    }
                    return time;
                },
                // v3.32 : profil de vitesse connu (durées avec et sans Poséidon)
                _hasSpeed: function hasSpeed() {
                    var sp = this._speed;
                    return !!sp && typeof sp.dW === 'number' && sp.dW > 0 && typeof sp.dN === 'number' && sp.dN >= sp.dW;
                },
                // v3.32 : cale le départ du profil sur une heure d'arrivée exacte (Conseiller militaire)
                _anchorSpeedTo: function anchorSpeedTo(arrival) {
                    if (!this._hasSpeed() || typeof arrival !== 'number' || !isFinite(arrival)) return;
                    // L'arrivée croît avec le départ, entre départ + dW et départ + dN : dichotomie
                    var sp = this._speed, lo = arrival - sp.dN, hi = arrival - sp.dW;
                    for (var i = 0; i < 50 && hi - lo > 0.5; i++) {
                        sp.depart = (lo + hi) / 2;
                        if (arrivalWithPoseidon(sp) > arrival) hi = sp.depart; else lo = sp.depart;
                    }
                    sp.depart = Math.round((lo + hi) / 2);
                },
                // v3.32 : Poséidon a pris fin (ou prendra fin) à l'heure de jeu « end ». Le trajet ne garde le
                // bonus que jusque-là ; une fin plus tardive (réactivation) ne change rien. Renvoie true si
                // l'heure d'arrivée a changé.
                _setPoseidonEnd: function setPoseidonEnd(end) {
                    if (!this._hasSpeed() || !(this._speed.dN > this._speed.dW)) return false;
                    if (typeof end !== 'number' || !isFinite(end)) return false;
                    var sp = this._speed;
                    if (sp.until !== null && sp.until !== undefined && sp.until <= end) return false;
                    var before = this.getArrivalTime();
                    sp.until = end;
                    if (this.stage == Constants.Movements.Stage.EN_ROUTE && !this._etaUnknown &&
                        typeof sp.depart === 'number') {
                        this.completionTime = arrivalWithPoseidon(sp);
                        this.transportTime = this.completionTime - sp.depart;
                        this._cancelTimer();
                        this._startTimer();
                    }
                    return Math.abs(this.getArrivalTime() - before) >= 1000;
                },
                // v2.32 : durée de trajet connue (nombre > 0 ; 0, null, NaN = inconnue)
                _hasTransportTime: function hasTransportTime() {
                    return typeof this.transportTime === 'number' && isFinite(this.transportTime) && this.transportTime > 0;
                },
                // v2.32 : heure d'arrivée inconnue (en chargement sans trajet, ou chargement terminé)
                isEtaUnknown: function isEtaUnknown() {
                    return !!this._etaUnknown ||
                        (this.stage == Constants.Movements.Stage.LOADING && !this._hasTransportTime());
                },
                getUnits: function getUnits() {
                    return this.units;
                },
                getResource: function getResource(resourceName) {
                    return this.resources[resourceName];
                },
                isHostile: function isHostile() {
                    return this.type.indexOf('hostile') >= 0;
                },
                isOwn: function isOwn() {
                    return this.type.indexOf('own') >= 0;
                }
            });

            _impTypes.civilizationData = CivilizationData;
            _impTypes.movement = Movement;

