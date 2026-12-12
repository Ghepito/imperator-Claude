            // v3.32 : lit, dans la page du formulaire Transporter, ce que le jeu utilise pour la durée :
            // transportConfig (bonus du monde, du gouvernement, de l'Archive, Poséidon, distance, file du port,
            // vitesse de chargement) et les curseurs (tirant d'eau, Triton, navires de charge).
            // Renvoie { depart, profile: { depart:null, dW, dN, until }, params, poseidonEffect } ou null.
            function readTransportSpeed(win, totalResources, gameNow) {
                var cfg = win && win.transportConfig;
                if (!cfg || !(Number(cfg.distance) >= 0) || !(Number(cfg.fleetJourneyTime) > 0)) return null;
                var ctl = win.journeyDurationTriton || {};
                var draft = win.transporterDraft || {}, count = win.transporterCount || {};
                var num = function(v, d) { var n = parseFloat(v); return isFinite(n) ? n : d; };
                var p = {
                    distance: num(cfg.distance, 0),
                    transporterSpeed: num(ctl.transporterSpeed, num(cfg.transporterSpeed, 60)),
                    worldBonus: num(ctl.worldBonus, num(cfg.worldBonus, 1)),
                    governmentBonus: num(cfg.governmentBonus, 1),
                    freighterModifier: (num(draft.freighters, 0) > 0 && num(count.selectedFreighters, 0) > 0) ? 1 / 20 : 1,
                    triton: num(ctl.tritonInjectorLevel, num(cfg.tritonInjectorLevel, 0)),
                    archiveBonus: num(ctl.marineChartArchiveBonus, num(cfg.marineChartArchiveBonus, 1)),
                    fleetJourneyTime: num(cfg.fleetJourneyTime, 72000),
                    minimum: num(ctl.minimumJourneyDuration, num(cfg.minimumJourneyDuration, 0))
                };
                var poseidon = Math.max(0, num(cfg.poseidonEffect, 0));
                var ms = Constants.Time.MILLIS_PER_SECOND;
                var dW = journeySeconds(p, poseidon);
                // La durée calculée par le jeu fait foi si elle est là (mêmes entrées, même formule)
                var gameDur = num(ctl.journeyDuration, NaN);
                if (gameDur > 0 && Math.abs(gameDur - dW) > 2) {
                    console.log('[Imperator] Transport : durée du jeu ' + gameDur + ' s, calculée ' + dW + ' s');
                    dW = gameDur;
                }
                var dN = Math.max(dW, journeySeconds(p, 0));
                // Départ : navires libres (file du port, heure serveur en s) + chargement
                var loadingSpeed = num(cfg.loadingSpeed, 0);
                var loading = (cfg.needsLoading !== 0 && loadingSpeed > 0) ? Math.ceil((totalResources || 0) / loadingSpeed) : 0;
                var queue = num(cfg.queueTime, 0) * ms;
                if (!(queue > 0) || Math.abs(queue - gameNow) > 7 * 86400000) queue = gameNow;   // valeur douteuse
                var depart = Math.max(queue, gameNow) + loading * ms;
                return {
                    depart: depart,
                    profile: { depart: null, dW: dW * ms, dN: dN * ms, until: null },
                    poseidonEffect: poseidon,
                    params: { worldBonus: p.worldBonus, governmentBonus: p.governmentBonus,
                              fleetJourneyTime: p.fleetJourneyTime, minimum: p.minimum,
                              baseSpeed: num(cfg.transporterSpeed, 60), archiveBonus: p.archiveBonus }
                };
            }


            function processTransportForm(form) {
                var city = View.getCurrentCity();

                var transports = parseInt($('#transporterCount').val()) || 0;
                var resources = {};
                resources[Constants.Resources.WOOD] =
                    parseInt($('#textfield_wood').val()) || 0;
                resources[Constants.Resources.WINE] =
                    parseInt($('#textfield_wine').val()) || 0;
                resources[Constants.Resources.MARBLE] =
                    parseInt($('#textfield_marble').val()) || 0;
                resources[Constants.Resources.GLASS] =
                    parseInt($('#textfield_glass').val()) || 0;
                resources[Constants.Resources.SULFUR] =
                    parseInt($('#textfield_sulfur').val()) || 0;
                if ($('#createColony').length) {
                    resources[Constants.Resources.WOOD] += 1250;
                }

                var destinationCityId = parseInt($(form.elements['destinationCityId']).val());

                var totalResources =
                    resources[Constants.Resources.WOOD] +
                    resources[Constants.Resources.WINE] +
                    resources[Constants.Resources.MARBLE] +
                    resources[Constants.Resources.GLASS] +
                    resources[Constants.Resources.SULFUR];

                var loadingCompletion = View.gameTimeNow() +
                    (totalResources / city.getLoadingSpeed() * Constants.Time.MILLIS_PER_SECOND);

                // v3.32 : réglages du jeu pour ce trajet (bonus, Poséidon, tirant d'eau, Triton, file du port)
                var speed = null;
                try {
                    speed = readTransportSpeed(unsafeWindow, totalResources, View.gameTimeNow());
                } catch (eSpeed) { console.warn('[Imperator] Lecture du formulaire de transport échouée', eSpeed); }
                if (speed) loadingCompletion = speed.depart;

                var movement = new Movement(
                    -(new Date().getTime()),
                    'own',
                    loadingCompletion, //TODO: multiple loads from same town (if own) stack
                    Constants.Movements.Mission.TRANSPORT,
                    Constants.Movements.Stage.LOADING,
                    city.getId(),
                    destinationCityId,
                    transports,
                    new MilitaryUnits(),
                    resources
                    // TODO: transport time for towns other than one's that are tracked
                );

                if (speed) {
                    // Le constructeur a pu passer le mouvement en route (chargement nul) avec une estimation :
                    // on repart du départ réel avec le profil exact.
                    movement.stage = Constants.Movements.Stage.LOADING;
                    movement.completionTime = speed.depart;
                    movement._speed = speed.profile;
                    movement._etaUnknown = false;
                    movement.transportTime = speed.profile.dW;
                }

                View.registerNextIkariamAjaxRequestCallback(function saveTransportData(response) {
                    Utils.iterateIkariamAjaxResponse(response,
                                                     function lookForSuccessFeedback(index, name, data) {
                        if (name == Constants.IkariamAjaxResponseType.PROVIDE_FEEDBACK &&
                            data[0].type == 10) {
                            var changes = [];
                            if (speed) {   // v3.32
                                var civ = getCivilizationData();
                                civ._updateTransportParams(city.getId(), speed.params);
                                civ._updatePoseidon(speed.poseidonEffect, null, changes);
                                // Fin du Poséidon du départ (connue par le Temple), sinon tout le trajet
                                if (movement._speed.dN > movement._speed.dW) movement._speed.until = currentPoseidon().until;
                            }
                            getCivilizationData()._updateMovement(movement, changes);
                            raiseMovementsChanged(changes);
                        }
                    });
                });
            }

            function coordinatesEqual(coordinates1, coordinates2) {
                if (!coordinates1 || !coordinates2) {
                    return false;
                }
                return coordinates1[0] == coordinates2[0] &&
                    coordinates1[1] == coordinates2[1];
            }

            function processDeploymentForm(form) {
                var city = View.getCurrentCity();

                var transports = parseInt($('#transporterCount').html()) || 0;
                var mission = $(form.elements['function']).val() == 'deployArmy' ?
                    Constants.Movements.Mission.DEPLOY_ARMY : Constants.Movements.Mission.DEPLOY_NAVY;
                var destinationCityId = parseInt($(form.elements['destinationCityId']).val());
                var destinationCity = getCity(destinationCityId);

                var units = new MilitaryUnits();

                $.each(Constants.UnitIds, function countDeployingUnits(id, type) {
                    var elementId;
                    if (Constants.UnitData[type].isArmy) {
                        elementId = '#cargo_army_' + id;
                    } else {
                        elementId = '#cargo_fleet_' + id;
                    }
                    units._setCount(type, parseInt($(elementId).val()) || 0);
                });

                var cargoSize = units.getCargoSize();
                var loadingCompletion = new Date().getTime() +
                    (units.getCargoSize() / city.getLoadingSpeed() * Constants.Time.MILLIS_PER_SECOND);

                if (destinationCity &&
                    coordinatesEqual(destinationCity.getIslandCoordinates(),
                                     city.getIslandCoordinates())) {
                    loadingCompletion = new Date().getTime();
                }

                var movement = new Movement(
                    -(new Date().getTime()),
                    'own',
                    loadingCompletion, //TODO: multiple loads from same town (if own) stack
                    mission,
                    Constants.Movements.Stage.LOADING,
                    city.getId(),
                    destinationCityId,
                    transports,
                    units,
                    {}
                    // TODO: transport time for towns other than one's that are tracked
                );

                View.registerNextIkariamAjaxRequestCallback(function saveDeploymentData(response) {
                    Utils.iterateIkariamAjaxResponse(response,
                                                     function lookForSuccessFeedback(index, name, data) {
                        if (name == Constants.IkariamAjaxResponseType.PROVIDE_FEEDBACK &&
                            data[0].type == 10) {
                            var military = city.getMilitary();
                            military._decrement(units);
                            raiseMilitaryChanged([{
                                military: military,
                                city: city,
                                type: 'movement_started',
                            }]);

                            var changes = [];
                            getCivilizationData()._updateMovement(movement, changes);
                            raiseMovementsChanged(changes);
                        }
                    });
                });
            }

            function processPlunderForm(form) {
                var city = View.getCurrentCity();
                var transports = parseInt($('#transporterCount').html()) || 0;
                var destinationCityId = parseInt($(form.elements['destinationCityId']).val());
                var destinationCity = getCity(destinationCityId);

                var units = new MilitaryUnits();
                $.each(Constants.UnitIds, function countDeployingUnits(id, type) {
                    units._setCount(type, parseInt($('#cargo_army_' + id).val()) || 0);
                });

                var cargoSize = units.getCargoSize();
                var loadingCompletion = new Date().getTime() +
                    (units.getCargoSize() / city.getLoadingSpeed() * Constants.Time.MILLIS_PER_SECOND);
                if (destinationCity &&
                    coordinatesEqual(destinationCity.getIslandCoordinates(),
                                     city.getIslandCoordinates())) {
                    loadingCompletion = new Date().getTime();
                }

                var movement = new Movement(
                    -(new Date().getTime()),
                    'own',
                    loadingCompletion, //TODO: multiple loads from same town (if own) stack
                    Constants.Movements.Mission.PLUNDER,
                    Constants.Movements.Stage.LOADING,
                    city.getId(),
                    destinationCityId,
                    transports,
                    units,
                    {}
                    // TODO: transport time for towns other than one's that are tracked
                );

                View.registerNextIkariamAjaxRequestCallback(function savePlunderData(response) {
                    Utils.iterateIkariamAjaxResponse(response,
                                                     function lookForSuccessFeedback(index, name, data) {
                        if (name == Constants.IkariamAjaxResponseType.PROVIDE_FEEDBACK &&
                            data[0].type == 10) {
                            var military = city.getMilitary();
                            military._decrement(units);
                            raiseMilitaryChanged([{
                                military: military,
                                city: city,
                                type: 'movement_started',
                            }]);

                            var changes = [];
                            getCivilizationData()._updateMovement(movement, changes);
                            raiseMovementsChanged(changes);
                        }
                    });
                });
            }
