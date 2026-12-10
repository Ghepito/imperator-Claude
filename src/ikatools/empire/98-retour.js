
            return {
                updateAndStartTracking: Logging.debuggable(
                    { label: 'IkaTools.EmpireData.updateAndStartTracking', alwaysTime: true },
                    updateAndStartTracking),
                updateMovements: updateMovements,

                calculateTravelTime: calculateTravelTime,

                getCities: getCities,
                getOwnCities: getOwnCities,
                getCivilizationData: getCivilizationData,
                getCity: getCity,

                getDebugString: getDebugString,
                resetData: resetData,

                registerCivilizationDataChangedHandler: registerCivilizationDataChangedHandler,
                registerResourcesChangedHandler: registerResourcesChangedHandler,
                raiseResourcesChanged: raiseResourcesChanged,
                registerBuildingsChangedHandler: registerBuildingsChangedHandler,
                registerMilitaryChangedHandler: registerMilitaryChangedHandler,
                registerMovementsChangedHandler: registerMovementsChangedHandler,
                registerGoldChangedHandler: registerGoldChangedHandler,
                registerShrineChangedHandler: registerShrineChangedHandler, // v2.12
                refreshFinancesAndShrine: refreshFinancesAndShrine, // v2.07
                getIslandMiracles: getIslandMiracles, // v3.14
                getWorkshopData: getWorkshopData, // v3.25
                getWorkshopEffect: getWorkshopEffect, // v3.25
                getShipCapacity: getShipCapacity, // v3.25
                consolidateWorkshopLevels: consolidateWorkshopLevels, // v3.27
                getUnitUpkeep: getUnitUpkeep, // v3.28
                Highscore: { // v3.29 : classements
                    TYPES: HIGHSCORE_TYPES,
                    ALLY_TYPES: HIGHSCORE_ALLY_TYPES, // v3.30
                    types: function(scope) { return scope === 'ally' ? HIGHSCORE_ALLY_TYPES : HIGHSCORE_TYPES; },
                    get: getHighscoreData,
                    registerChangedHandler: registerHighscoreChangedHandler,
                    fetchAll: fetchAllHighscores,
                    isFetching: isFetchingHighscores,
                    setPinned: setHighscorePinned,
                    saveUi: saveHighscoreUi,
                    csv: function() { return highscoreCsv(getHighscoreData(), getHighscoreData('ally')); },
                },

                Espionage:Espionage,
            };
