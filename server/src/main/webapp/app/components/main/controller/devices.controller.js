// Localization completed
angular.module('headwind-kiosk')
    .directive('fileModel', ['$parse', function ($parse) {
        return {
            restrict: 'A',
            link: function (scope, element, attrs) {

                var model = $parse(attrs.fileModel);

                element.bind('change', function () {
                    scope.$apply(function () {
                        model.assign(scope, element[0].files[0]);
                    });
                });
            }
        };
    }])
    .controller('BatchDeviceController',
        function (
            $scope,
            $http,
            deviceService,
            alertService,
            localization
        ) {
            // Download template function is implemented here
            $scope.downloadTemplate = function () {
                window.location.href = 'rest/private/devices/batch/template';
            };


            $scope.devicesPreview = [];
            $scope.errorMsg = '';
            $scope.loading = false;
            $scope.isImported = false;


            // Preview functionality is implemented in the controller as requires special handling of the file upload.
            $scope.preview = function () {

                var formData = new FormData();
                formData.append("file", $scope.importFile);

                $scope.loading = true;

                $http.post(
                    "rest/private/devices/batch/preview",
                    formData,
                    {
                        transformRequest: angular.identity,
                        headers: {
                            "Content-Type": undefined
                        }
                    }
                ).then(function (response) {

                    $scope.loading = false;
                    if (response.data.status === "OK") {
                        $scope.devicesPreview = response.data.data.rows;
                    } else {
                        $scope.devicesPreview = [];
                    }
                    $scope.errorMsg = response.data.data.invalidRows == 0 ? '' : response.data.data.invalidRows + " " + localization.localize('devices.batch.import.validation.errors');

                }, function () {
                    $scope.loading = false;
                    alertService.onRequestFailure();
                });

            };

            // Import functionality is implemented here
            $scope.import = function () {

                if (!$scope.devicesPreview || !$scope.devicesPreview.length) {
                    return;
                }

                $scope.loading = true;

                $http.post(
                    'rest/private/devices/batch/import',
                    $scope.devicesPreview,
                    {
                        headers: {
                            'Content-Type': 'application/json'
                        }
                    }
                ).then(function (response) {

                    var result = response.data.data;

                    $scope.importCompleted = true;

                    $scope.importSuccessCount = result.successCount || 0;
                    $scope.importFailedCount = result.failedCount || 0;

                    /*
                    * If backend returns row-level results
                    */
                    if (result.rows) {
                        angular.forEach(result.rows, function (rowResult) {
                            angular.forEach($scope.devicesPreview, function (device) {
                                if (Number(device.rowNumber) === Number(rowResult.rowNumber)) {
                                    device.importSuccess = rowResult.success;
                                    device.importMessage = rowResult.message;
                                }
                            });
                        });
                    }
                }).catch(function (response) {

                    console.error('Batch import failed:', response);
                    $scope.validationErrors = [
                        'Import failed. Server returned HTTP ' + response.status
                    ];

                }).finally(function () {

                    $scope.loading = false;

                });
            };
            // $scope.import = function () {
            //     $scope.isImported = true;

            //     // var formData = new FormData();
            //     // formData.append("file", $scope.importFile);

            //     $http.post(
            //         "rest/private/devices/batch/import",
            //         // formData,
            //         {
            //             transformRequest: angular.identity,
            //             headers: {
            //                 "Content-Type": undefined
            //             }
            //         }
            //     ).then(function (response) {
            //         var rows = response.data.data.rows;
            //         angular.forEach(rows, function (result) {
            //             angular.forEach($scope.devicesPreview, function (device) {
            //                 if (device.rowNumber === result.rowNumber) {
            //                     device.importSuccess = result.success;
            //                     device.importMessage = result.message;
            //                 }
            //             });
            //         });
            //     }, alertService.onRequestFailure);
            // };
        })
    .controller('DevicesTabController', function ($scope, $rootScope, $state, $modal, $interval, $cookies, $window, $filter, $timeout, $http,
        confirmModal, deviceService, groupService, settingsService, hintService,
        authService, pluginService, configurationService, alertService,
        spinnerService, localization, utils, configEnvironment, devicesFilterHandoff) {

        var saveDeviceSearchParams = function () {
            var expireDate = new Date();
            expireDate.setTime(expireDate.getTime() + 600);
            expireDate.setDate(expireDate.getDate());

            var searchData = {
                searchParams: $scope.searchParams,
                paging: $scope.paging,
                additionalParams: $scope.additionalParams,
                selection: $scope.selection
            };

            $cookies.put('deviceSearch', JSON.stringify(searchData));
        };

        var restoreDeviceSearchParams = function () {
            if ($cookies.get('deviceSearch')) {
                var deviceSearch = JSON.parse($cookies.get('deviceSearch'));
                $scope.searchParams = deviceSearch.searchParams;
                $scope.paging = deviceSearch.paging;
                $scope.additionalParams = deviceSearch.additionalParams;
                $scope.selection = deviceSearch.selection;
                return true;
            } else {
                return false;
            }
        };

        if (!restoreDeviceSearchParams()) {
            $scope.searchParams = {};
            $scope.selection = {
                all: false,
                groupId: -1,
                configurationId: -1
            };

            $scope.additionalParams = {
                enabled: false,
                dateFrom: null,
                dateTo: null,
                launcherVersion: '',
                installationStatus: null,
                androidVersion: '',
                buildDescription: '',
                onlineOrOffline: null,
                onlineTimeSelect: null,
                onlineTimeEnter: '15',
                kioskMode: null,
                mdmMode: null
            };

            $scope.paging = {
                pageNum: 1,
                pageSize: 50,
                totalItems: 0,
                sortBy: null,
                sortAsc: true
            };
        }

        $scope.localization = localization;
        $scope.dateFormat = localization.localize('devices.date.format');

        $scope.toggleAdditionalParams = function () {
            $scope.additionalParams.enabled = !$scope.additionalParams.enabled;
            if (!$scope.additionalParams.enabled) {
                $scope.additionalParams.dateFrom = null;
                $scope.additionalParams.dateTo = null;
                $scope.additionalParams.launcherVersion = '';
                $scope.additionalParams.installationStatus = '';
                $scope.search();
            }
        };

        $scope.createTimeFormat = localization.localize('format.devices.date.createTime');
        $scope.datePickerOptions = { 'show-weeks': false };
        $scope.openDatePickers = {
            'dateFrom': false,
            'dateTo': false
        };

        $scope.openDateCalendar = function ($event, isStartDate) {
            $event.preventDefault();
            $event.stopPropagation();

            if (isStartDate) {
                $scope.openDatePickers.dateFrom = true;
            } else {
                $scope.openDatePickers.dateTo = true;
            }
        };

        $scope.installStatusOptions = [
            { id: 'ALL', name: localization.localize('form.devices.selection.install.status.all') },
            { id: 'SUCCESS', name: localization.localize('form.devices.selection.install.status.success') },
            { id: 'VERSION_MISMATCH', name: localization.localize('form.devices.selection.install.status.version.mismatch') },
            { id: 'FAILURE', name: localization.localize('form.devices.selection.install.status.failure') }
        ];

        // ---------------------------------------------------------------
        // Presentation-only additions for the redesigned filter bar/panel,
        // status tiles, filter chips, bulk-selection action bar, status
        // legend and table density. None of this renames or replaces the
        // existing searchParams/additionalParams/selection/paging bindings
        // or buildSearchRequest() - it only reads/writes the same fields.
        // ---------------------------------------------------------------

        // "Filters" button/panel visibility is intentionally decoupled from
        // additionalParams.enabled (which still means "are these fields
        // included in the search request", exactly as before) so opening
        // the panel to look around never silently changes search results.
        // The panel always starts collapsed, even when filters from a
        // previous session are already applied - the active-filter badge
        // and the chips below the bar are what surface that, not the panel
        // being pre-opened.
        $scope.filterPanelOpen = false;

        $scope.toggleFilterPanel = function () {
            $scope.filterPanelOpen = !$scope.filterPanelOpen;
        };

        $scope.applyAdvancedFilters = function () {
            $scope.additionalParams.enabled = true;
            $scope.filterPanelOpen = false;
            refreshFilterChips();
            $scope.initSearch();
        };

        var ADDITIONAL_PARAM_DEFAULTS = {
            dateFrom: null,
            dateTo: null,
            launcherVersion: '',
            installationStatus: '',
            androidVersion: '',
            buildDescription: '',
            onlineOrOffline: null,
            onlineTimeSelect: null,
            onlineTimeEnter: '15',
            kioskMode: null,
            mdmMode: null,
            imeiChanged: false
        };

        // Opened from a configuration card's device count (Configurations page): show exactly
        // that configuration's devices - the existing Configuration filter set, the other
        // filters cleared, first page. Applied before the page's first search runs.
        var handoffConfigurationId = devicesFilterHandoff.take();
        if (handoffConfigurationId) {
            $scope.searchParams = $scope.searchParams || {};
            $scope.searchParams.searchValue = '';
            $scope.selection.groupId = -1;
            $scope.selection.configurationId = handoffConfigurationId;
            angular.extend($scope.additionalParams, angular.copy(ADDITIONAL_PARAM_DEFAULTS));
            $scope.additionalParams.enabled = false;
            $scope.paging.pageNum = 1;
        }

        $scope.resetAdditionalParams = function () {
            angular.extend($scope.additionalParams, angular.copy(ADDITIONAL_PARAM_DEFAULTS));
            $scope.activeStatusTile = null;
            refreshFilterChips();
            $scope.initSearch();
        };

        // Counts only the filters that are actually sent (additionalParams.enabled
        // gates all of them in buildSearchRequest) - drives the "Filters" button badge.
        $scope.activeFilterCount = function () {
            var p = $scope.additionalParams;
            if (!p.enabled) {
                return 0;
            }
            var count = 0;
            if (p.dateFrom) count++;
            if (p.dateTo) count++;
            if (p.installationStatus && p.installationStatus !== 'ALL' && p.installationStatus.length > 0) count++;
            if (p.launcherVersion && p.launcherVersion.trim().length > 0) count++;
            if (p.androidVersion && p.androidVersion.trim().length > 0) count++;
            if (p.buildDescription && p.buildDescription.trim().length > 0) count++;
            if (p.onlineOrOffline) count++;
            if (p.mdmMode !== null && p.mdmMode !== '' && p.mdmMode !== undefined) count++;
            if (p.kioskMode !== null && p.kioskMode !== '' && p.kioskMode !== undefined) count++;
            if (p.imeiChanged) count++;
            return count;
        };

        var yesNoLabel = function (value) {
            return value === '1' ? localization.localize('form.selection.status.yes') : localization.localize('form.selection.status.no');
        };

        // $scope.filterChips is the cached array the template's ng-repeat actually
        // iterates - computeFilterChips() builds a brand new array every call, and
        // calling that directly from ng-repeat (its first, broken version) sent
        // AngularJS into an infinite $digest loop (verified live: "[$rootScope:
        // infdig] 10 $digest() iterations reached"), since ng-repeat never sees a
        // stable array reference to settle on. refreshFilterChips() is called
        // explicitly at every point the underlying filters can change instead.
        $scope.filterChips = [];
        var refreshFilterChips = function () {
            $scope.filterChips = computeFilterChips();
        };

        var computeFilterChips = function () {
            var chips = [];
            if ($scope.selection.groupId !== -1 && $scope.groups) {
                var g = $scope.groups.find(function (x) { return x.id === $scope.selection.groupId; });
                if (g) {
                    chips.push({ key: 'group', label: localization.localize('table.heading.device.group') + ': ' + g.name });
                }
            }
            if ($scope.selection.configurationId !== -1 && $scope.configurations) {
                var c = $scope.configurations.find(function (x) { return x.id === $scope.selection.configurationId; });
                if (c) {
                    chips.push({ key: 'configuration', label: localization.localize('table.heading.device.configuration') + ': ' + c.name });
                }
            }

            var p = $scope.additionalParams;
            if (p.enabled) {
                if (p.dateFrom || p.dateTo) {
                    var from = p.dateFrom ? $filter('date')(p.dateFrom, 'yyyy-MM-dd') : '…';
                    var to = p.dateTo ? $filter('date')(p.dateTo, 'yyyy-MM-dd') : '…';
                    chips.push({ key: 'dateRange', label: localization.localize('form.settings.common.enrollment.date') + ': ' + from + ' – ' + to });
                }
                if (p.onlineOrOffline) {
                    var statusLabel = p.onlineOrOffline === '1' ? localization.localize('form.devices.selection.online') : localization.localize('form.devices.selection.offline');
                    chips.push({ key: 'onlineOrOffline', label: localization.localize('table.heading.device.status') + ': ' + statusLabel });
                }
                if (p.installationStatus && p.installationStatus !== 'ALL' && p.installationStatus.length > 0) {
                    var opt = $scope.installStatusOptions.find(function (o) { return o.id === p.installationStatus; });
                    chips.push({ key: 'installationStatus', label: localization.localize('form.devices.label.installation.status') + ': ' + (opt ? opt.name : p.installationStatus) });
                }
                if (p.mdmMode !== null && p.mdmMode !== '' && p.mdmMode !== undefined) {
                    chips.push({ key: 'mdmMode', label: localization.localize('form.settings.common.mdm.mode') + ': ' + yesNoLabel(p.mdmMode) });
                }
                if (p.kioskMode !== null && p.kioskMode !== '' && p.kioskMode !== undefined) {
                    chips.push({ key: 'kioskMode', label: localization.localize('form.settings.common.kiosk.mode') + ': ' + yesNoLabel(p.kioskMode) });
                }
                if (p.launcherVersion && p.launcherVersion.trim().length > 0) {
                    chips.push({ key: 'launcherVersion', label: localization.localize('search.placeholder.launcher.version') + ': ' + p.launcherVersion });
                }
                if (p.androidVersion && p.androidVersion.trim().length > 0) {
                    chips.push({ key: 'androidVersion', label: localization.localize('form.settings.common.android.version') + ': ' + p.androidVersion });
                }
                if (p.buildDescription && p.buildDescription.trim().length > 0) {
                    chips.push({ key: 'buildDescription', label: localization.localize('form.settings.common.build.description') + ': ' + p.buildDescription });
                }
                if (p.imeiChanged) {
                    chips.push({ key: 'imeiChanged', label: localization.localize('form.devices.selection.imei.changed') });
                }
            }

            return chips;
        };

        $scope.removeFilterChip = function (key) {
            switch (key) {
                case 'group': $scope.selection.groupId = -1; break;
                case 'configuration': $scope.selection.configurationId = -1; break;
                case 'dateRange': $scope.additionalParams.dateFrom = null; $scope.additionalParams.dateTo = null; break;
                case 'onlineOrOffline': $scope.additionalParams.onlineOrOffline = null; $scope.activeStatusTile = null; break;
                case 'installationStatus': $scope.additionalParams.installationStatus = ''; break;
                case 'mdmMode': $scope.additionalParams.mdmMode = null; break;
                case 'kioskMode': $scope.additionalParams.kioskMode = null; break;
                case 'launcherVersion': $scope.additionalParams.launcherVersion = ''; break;
                case 'androidVersion': $scope.additionalParams.androidVersion = ''; break;
                case 'buildDescription': $scope.additionalParams.buildDescription = ''; break;
                case 'imeiChanged': $scope.additionalParams.imeiChanged = false; break;
            }
            refreshFilterChips();
            $scope.initSearch();
        };

        $scope.clearAllFilterChips = function () {
            $scope.selection.groupId = -1;
            $scope.selection.configurationId = -1;
            $scope.resetAdditionalParams();
        };

        // ---------- Status summary tiles ----------
        // Counts come from GET rest/private/devices/summary (deviceService.
        // getStatusSummary): one aggregate query on the server with the same
        // definitions this page used to apply in the browser to the full,
        // unpaginated device list (status = the list's 2h/4h statusCode;
        // "needs attention" = the permissions/applications/files pills below
        // showing a problem - see getDeviceStatusSummary in DeviceMapper.xml)
        // and the same access rules as the device list. Like before, the
        // tiles follow only the Group and Configuration selections (not the
        // search text or the advanced filters) and refresh on every search -
        // now in parallel with the table instead of after it (the global
        // spinner interceptor problem only affected two requests to the same
        // URL). The per-number skeleton only shows when the group/
        // configuration changes; a refresh with the same selection updates
        // the numbers in place.
        $scope.statusTiles = null;
        $scope.statusTilesLoading = false;
        $scope.activeStatusTile = null;
        var statusTilesRequestSeq = 0;
        var statusTilesKey = null;

        var loadStatusTiles = function () {
            var params = {};
            if ($scope.selection.groupId > 0) {
                params.groupId = $scope.selection.groupId;
            }
            if ($scope.selection.configurationId > 0) {
                params.configurationId = $scope.selection.configurationId;
            }
            var key = (params.groupId || '') + '|' + (params.configurationId || '');
            var seq = ++statusTilesRequestSeq;
            $scope.statusTilesLoading = key !== statusTilesKey;
            deviceService.getStatusSummary(params, function (response) {
                if (seq !== statusTilesRequestSeq) {
                    return; // a newer request is on its way
                }
                $scope.statusTilesLoading = false;
                if (response.status === 'OK' && response.data) {
                    statusTilesKey = key;
                    $scope.statusTiles = {
                        total: response.data.total,
                        online: response.data.online,
                        idle: response.data.idle,
                        offline: response.data.offline,
                        attention: response.data.needsAttention
                    };
                }
            }, function () {
                if (seq === statusTilesRequestSeq) {
                    $scope.statusTilesLoading = false;
                }
            });
        };

        // Online/Offline tiles map to the exact same 2h/4h thresholds the
        // status dot itself uses (see calculateStatusText/DeviceMapper.xml).
        // Idle (the 2h-4h band) and "Needs attention" (permission/app/files
        // status) have no equivalent single-sided request parameter on the
        // existing search API, so - rather than fake a filter that wouldn't
        // actually match what the tile counted - those two tiles are
        // count-only and are not clickable.
        $scope.selectStatusTile = function (tile) {
            if ($scope.activeStatusTile === tile) {
                tile = null;
            }
            $scope.activeStatusTile = tile;
            $scope.additionalParams.enabled = true;

            if (tile === 'online') {
                $scope.additionalParams.onlineOrOffline = '1';
                $scope.additionalParams.onlineTimeSelect = '120';
            } else if (tile === 'offline') {
                $scope.additionalParams.onlineOrOffline = '2';
                $scope.additionalParams.onlineTimeSelect = '1';
                $scope.additionalParams.onlineTimeEnter = '240';
            } else {
                $scope.additionalParams.onlineOrOffline = null;
            }

            refreshFilterChips();
            $scope.initSearch();
        };

        // ---------- Bulk-selection action bar ----------
        $scope.selectedDeviceCount = function () {
            if (!$scope.devices) {
                return 0;
            }
            return $scope.devices.filter(function (d) { return d.selected; }).length;
        };

        $scope.clearSelection = function () {
            if ($scope.devices) {
                $scope.devices.forEach(function (d) { d.selected = false; });
            }
            $scope.selection.all = false;
        };

        // ---------- Status pill legend popover ----------
        $scope.statusLegendOpen = false;
        $scope.toggleStatusLegend = function () {
            $scope.statusLegendOpen = !$scope.statusLegendOpen;
        };

        // ---------- Table density (comfortable/compact) ----------
        $scope.tableDensity = $window.localStorage.getItem('HMDM_devicesTableDensity') || 'comfortable';
        $scope.setTableDensity = function (mode) {
            $scope.tableDensity = mode;
            $window.localStorage.setItem('HMDM_devicesTableDensity', mode);
        };

        // ---------- "Needs attention" pill click-through ----------
        // Opens the Detailed Information plugin's per-device page, if that
        // plugin happens to be installed/enabled - otherwise the pill is
        // informational only (tooltip still shows the specific problem).
        $scope.openDeviceDetails = function (device) {
            var hasDeviceInfoPlugin = ($scope.plugins || []).some(function (p) { return p.identifier === 'deviceinfo'; });
            if (hasDeviceInfoPlugin) {
                $state.transitionTo('plugin-deviceinfo', { deviceNumber: device.number });
            }
        };

        $scope.firstRecord = function () {
            if ($scope.paging.totalItems == 0) {
                return 0;
            }
            return ($scope.paging.pageNum - 1) * $scope.paging.pageSize + 1;
        };

        $scope.lastRecord = function () {
            var l = $scope.paging.pageNum * $scope.paging.pageSize;
            if (l > $scope.paging.totalItems) {
                return $scope.paging.totalItems;
            }
            return l;
        };

        $scope.sortData = function (sortBy) {
            if (!sortBy) {
                return; // a column that isn't sortable (e.g. Main app version)
            }
            if ($scope.paging.sortBy !== sortBy) {
                $scope.paging.sortBy = sortBy;
                $scope.paging.sortAsc = true;
            } else {
                $scope.paging.sortAsc = !$scope.paging.sortAsc;
            }
            $scope.search();
        };

        $scope.$watch('paging.pageNum', function () {
            $scope.search();
            $window.scrollTo(0, 0);
        });

        $scope.hasPermission = authService.hasPermission;

        $scope.plugins = [];

        $scope.status = {
            isopen: false
        };

        $scope.formatMultiLine = function (text) {
            if (!text) {
                return text;
            } else {
                return text.replace(/\n/g, "<br/>");
            }
        };

        $scope.initSearch = function () {
            $scope.paging.pageNum = 1;
            $scope.search();
        };

        $scope.toggled = function (open) {
            $log.log('Dropdown is now: ', open);
        };

        $scope.toggleDropdown = function ($event) {
            $event.preventDefault();
            $event.stopPropagation();
            $scope.status.isopen = !$scope.status.isopen;
        };

        groupService.getAllGroups(function (response) {
            $scope.groups = response.data;
            $scope.groups.unshift({ id: -1, name: localization.localize('devices.group.options.all') });
            refreshFilterChips();
        });

        configurationService.getAllConfigNames(function (response) {
            $scope.configurations = response.data;
            $scope.configurations.unshift({ id: -1, name: localization.localize('devices.configuration.options.all') });
            refreshFilterChips();
        });

        // Environment marker dots on the configuration pills (display only)
        $scope.configEnvironment = configEnvironment;
        $scope.configEnvironments = {};
        configurationService.getEnvironments(function (response) {
            if (response.status === 'OK' && response.data) {
                $scope.configEnvironments = response.data;
            }
        }, angular.noop);
        $scope.configEnvironmentOf = function (configuration) {
            return configuration ? $scope.configEnvironments[configuration.id] : null;
        };

        var loadCommonSettings = function (completion) {
            settingsService.getSettings({}, function (response) {
                if (response.data) {
                    // Common settings
                    $scope.commonSettings = response.data;
                    if (completion) {
                        completion();
                    }
                }
            })
        };

        var user = authService.getUser();
        if (user.allConfigAvailable) {
            $scope.availableConfigs = null;
        } else {
            $scope.availableConfigs = [];
            user.configurations.forEach(function (config) {
                $scope.availableConfigs.push(config.id);
            });
        }
        // !config guards devices with no assigned configuration at all -
        // without it, config.id below throws, and since this runs inside
        // the Configuration cell's ng-if, Angular silently swallows the
        // exception and skips rendering that one <td> (ng-if's documented
        // behavior for a throwing expression), which then misaligns every
        // following cell in that row against the header. Confirmed live:
        // any device with configuration == null reproduced exactly this.
        $scope.configAvailable = function (config) {
            return !config || $scope.availableConfigs == null ||
                $scope.availableConfigs.indexOf(config.id) !== -1;
        };

        var loadSettings = function (completion) {
            var user = authService.getUser();
            if (user.userRole) {
                settingsService.getUserRoleSettings({ roleId: user.userRole.id }, function (response) {
                    if (response.data) {
                        // Display settings
                        $scope.settings = response.data;
                    }
                });
            }
            loadCommonSettings(completion);
        };

        var resolveDeviceField = function (serverData, deviceInfoData) {
            if (serverData === deviceInfoData) {
                return [serverData, '', ''];
            } else if (serverData.length === 0 && deviceInfoData.length > 0) {
                return [deviceInfoData, '', ''];
            } else if (serverData.length > 0 && deviceInfoData.length === 0) {
                return [serverData, localization.localize('devices.no.data'), 'no-device-data'];
            } else {
                let localizedText = localization.localize('devices.settings.conformance.broken').replace('${serverData}', serverData);
                return [deviceInfoData, localizedText, 'device-data-mismatch'];
            }
        };

        var checkExpiryTime = function () {
            if ($scope.commonSettings.expiryTime) {
                var expiryDays = ($scope.commonSettings.expiryTime - new Date()) / 86400000;
                var expiryWarningAttrName = 'hmdm-expiry-warning-time';
                if (expiryDays <= 3) {
                    var expirymessage = expiryDays <= 0 ? 'account.expired' : 'account.expiring';
                    var expiryWarningTime = $window.localStorage.getItem(expiryWarningAttrName);
                    if (!expiryWarningTime || expiryWarningTime < (new Date()) - 86400000) {
                        alertService.showAlertMessage(localization.localize(expirymessage).replace('${days}', Math.ceil(expiryDays)));
                        $window.localStorage.setItem(expiryWarningAttrName, (new Date()) * 1);
                    }
                }
                if (expiryDays <= 0) {
                    $rootScope.$emit('SHOW_EXPIRY_WARNING');
                    $scope.accountExpired = true;
                    $scope.search();
                }
            }
        };

        loadSettings(checkExpiryTime);

        var sub = $rootScope.$on('aero_COMMON_SETTINGS_UPDATED', function () {
            loadSettings();
        });
        $scope.$on('$destroy', sub);

        $scope.init = function () {
            $rootScope.settingsTabActive = false;
            $rootScope.pluginsTabActive = false;
            $scope.search(false, function () {
                // Hints are shown after all devices are loaded
                $timeout(function () {
                    hintService.onStateChangeSuccess();
                }, 300);
            });
        };

        $scope.showSpinner = false;
        var searchIsRunning = false;

        var buildSearchRequest = function () {
            var request = {
                value: $scope.searchParams.searchValue,
                groupId: $scope.selection.groupId,
                configurationId: $scope.selection.configurationId,
                pageNum: $scope.paging.pageNum,
                pageSize: $scope.paging.pageSize,
                sortBy: $scope.paging.sortBy,
                sortDir: $scope.paging.sortAsc ? "ASC" : "DESC",
                fastSearch: $scope.searchParams.fastSearch
            };

            if ($scope.additionalParams.enabled) {
                request["enrollmentDateFrom"] = $scope.additionalParams.dateFrom;
                request["enrollmentDateTo"] = $scope.additionalParams.dateTo;
                if ($scope.additionalParams.launcherVersion && $scope.additionalParams.launcherVersion.trim().length > 0) {
                    request["launcherVersion"] = $scope.additionalParams.launcherVersion;
                }
                if ($scope.additionalParams.androidVersion && $scope.additionalParams.androidVersion.trim().length > 0) {
                    request["androidVersion"] = $scope.additionalParams.androidVersion;
                }
                if ($scope.additionalParams.buildDescription && $scope.additionalParams.buildDescription.trim().length > 0) {
                    request["buildDescription"] = $scope.additionalParams.buildDescription;
                }
                if ($scope.additionalParams.mdmMode !== null && $scope.additionalParams.mdmMode !== '') {
                    request["mdmMode"] = $scope.additionalParams.mdmMode === '1' ? true : false;
                }
                if ($scope.additionalParams.kioskMode !== null && $scope.additionalParams.kioskMode !== '') {
                    request["kioskMode"] = $scope.additionalParams.kioskMode === '1' ? true : false;
                }
                if ($scope.additionalParams.onlineOrOffline) {
                    var time = $scope.additionalParams.onlineTimeSelect;
                    if (time == 1) {
                        time = $scope.additionalParams.onlineTimeEnter;
                    }
                    time *= 60000;
                    if ($scope.additionalParams.onlineOrOffline == 1) {
                        request["onlineLaterMillis"] = time;
                    } else {
                        request["onlineEarlierMillis"] = time;
                    }
                }
                if ($scope.additionalParams.installationStatus !== 'ALL'
                    && $scope.additionalParams.installationStatus
                    && $scope.additionalParams.installationStatus.length > 0) {
                    request["installationStatus"] = $scope.additionalParams.installationStatus;
                }
                if ($scope.additionalParams.imeiChanged) {
                    request["imeiChanged"] = true;
                }
            }

            return request;
        };

        $scope.search = function (spinnerHidden, callback) {
            if (searchIsRunning) {
                console.log("Skipping device search since a previous search is pending", new Error());
                return;
            }

            saveDeviceSearchParams();

            $scope.errorMessage = undefined;

            if ($scope.additionalParams.enabled) {
                if ($scope.additionalParams.dateFrom && $scope.additionalParams.dateTo) {
                    if ($scope.additionalParams.dateFrom > $scope.additionalParams.dateTo) {
                        $scope.errorMessage = localization.localize('error.date.range.invalid');
                        return;
                    }
                }
            }

            searchIsRunning = true;
            $scope.showSpinner = !spinnerHidden;
            if ($scope.showSpinner) {
                spinnerService.show('spinner2');
            }

            var request = buildSearchRequest();
            loadStatusTiles(); // independent of the table request

            deviceService.getAllDevices(request, function (response) {
                $scope.selection.all = false;
                searchIsRunning = false;
                if ($scope.showSpinner) {
                    spinnerService.close('spinner2');
                }
                $scope.showSpinner = false;

                if (response.data && response.data.devices.items) {

                    var configurations = response.data.configurations;

                    var counter = 0;
                    response.data.devices.items.forEach(function (device) {
                        var deviceInfo = $scope.getDeviceInfo(device);
                        var serverIMEI = device.imei || '';
                        var deviceInfoIMEI = deviceInfo ? (deviceInfo.imei || '') : '';
                        var resolvedIMEI = resolveDeviceField(serverIMEI, deviceInfoIMEI);
                        device.displayedIMEI = resolvedIMEI[0];
                        device.imeiTooltip = resolvedIMEI[1];
                        device.imeiTooltipClass = resolvedIMEI[2];
                        device.configuration = configurations[device.configurationId];
                        if (device.configurationId && !device.configuration) {
                            // The Configuration column's cell (devices.html) treats a falsy
                            // device.configuration as "no configuration assigned" and renders
                            // a dash - which is wrong if the device DOES have a
                            // configurationId but the server's response.data.configurations
                            // map just didn't include that id's entry. Loud warning instead
                            // of a silently-wrong dash, since this case is otherwise
                            // indistinguishable from a device that genuinely has none.
                            console.warn('Device ' + device.number + ' has configurationId ' + device.configurationId +
                                ' but no matching entry in response.data.configurations - Configuration column will show empty for it.');
                        }

                        var serverPhone = device.phone || '';
                        var deviceInfoPhone = deviceInfo ? (deviceInfo.phone || '') : '';
                        var resolvedPhone = resolveDeviceField(serverPhone, deviceInfoPhone);
                        device.displayedPhone = resolvedPhone[0];
                        device.phoneTooltip = resolvedPhone[1];
                        device.phoneTooltipClass = resolvedPhone[2];

                        if ($scope.accountExpired) {
                            if (counter == 3) {
                                device.class = 'expired-device-opacity1';
                            } else if (counter == 4) {
                                device.class = 'expired-device-opacity2';
                            } else if (counter > 4) {
                                device.class = 'expired-device-hidden';
                            }
                            counter++;
                        }

                    });

                    $scope.devices = response.data.devices.items;
                    for (var i = 0; i < $scope.devices.length; i++) {
                        $scope.devices[i].lastUpdateDate = new Date($scope.devices[i].lastUpdate);
                    }

                    $scope.paging.totalItems = response.data.devices.totalItemsCount;

                    refreshFilterChips();

                    if (callback) {
                        callback();
                    }
                }
            }, function () {
                searchIsRunning = false;
                if ($scope.showSpinner) {
                    spinnerService.close('spinner2');
                }
                $scope.showSpinner = false;
            });
        };

        $scope.exportingReport = false;

        // Mirrors the columns rendered in devices.html, in the same order, so the
        // exported report always matches whatever columns are currently visible
        // on screen (driven by the "Visible columns" role settings). Adding a new
        // exportable column on screen only requires adding one entry here.
        var REPORT_COLUMN_DEFINITIONS = [
            {key: 'DeviceStatus', visible: function () { return $scope.settings.columnDisplayedDeviceStatus; }},
            {key: 'DeviceDate', visible: function () { return $scope.settings.columnDisplayedDeviceDate; }},
            {key: 'DeviceNumber', visible: function () { return $scope.settings.columnDisplayedDeviceNumber; }},
            {key: 'DeviceImei', visible: function () { return $scope.settings.columnDisplayedDeviceImei; }},
            {key: 'DevicePhone', visible: function () { return $scope.settings.columnDisplayedDevicePhone; }},
            {key: 'DeviceModel', visible: function () { return $scope.settings.columnDisplayedDeviceModel; }},
            {key: 'DevicePermissionsStatus', visible: function () { return $scope.settings.columnDisplayedDevicePermissionsStatus; }},
            {key: 'DeviceAppInstallStatus', visible: function () { return $scope.settings.columnDisplayedDeviceAppInstallStatus; }},
            {key: 'DeviceFilesStatus', visible: function () { return $scope.settings.columnDisplayedDeviceFilesStatus; }},
            {key: 'DeviceConfiguration', visible: function () { return $scope.settings.columnDisplayedDeviceConfiguration; }},
            {key: 'DeviceDesc', visible: function () { return $scope.settings.columnDisplayedDeviceDesc; }},
            {key: 'DeviceGroup', visible: function () { return $scope.settings.columnDisplayedDeviceGroup; }},
            {key: 'LauncherVersion', visible: function () { return $scope.settings.columnDisplayedLauncherVersion; }},
            {key: 'BatteryLevel', visible: function () { return $scope.settings.columnDisplayedBatteryLevel; }},
            {key: 'DefaultLauncher', visible: function () { return $scope.settings.columnDisplayedDefaultLauncher; }},
            {key: 'MdmMode', visible: function () { return $scope.settings.columnDisplayedMdmMode; }},
            {key: 'KioskMode', visible: function () { return $scope.settings.columnDisplayedKioskMode; }},
            {key: 'AndroidVersion', visible: function () { return $scope.settings.columnDisplayedAndroidVersion; }},
            {key: 'BuildDescription', visible: function () { return $scope.settings.columnDisplayedBuildDescription; }},
            {key: 'EnrollmentDate', visible: function () { return $scope.settings.columnDisplayedEnrollmentDate; }},
            {key: 'Serial', visible: function () { return $scope.settings.columnDisplayedSerial; }},
            {key: 'Mac', visible: function () { return $scope.settings.columnDisplayedSerial; }},
            {key: 'PublicIp', visible: function () { return $scope.settings.columnDisplayedPublicIp; }},
            {key: 'Custom1', visible: function () { return $scope.settings.columnDisplayedCustom1 && $scope.commonSettings.customPropertyName1; }},
            {key: 'Custom2', visible: function () { return $scope.settings.columnDisplayedCustom2 && $scope.commonSettings.customPropertyName2; }},
            {key: 'Custom3', visible: function () { return $scope.settings.columnDisplayedCustom3 && $scope.commonSettings.customPropertyName3; }},
            // Appended last so every existing export column keeps its position
            {key: 'MainApp', visible: function () { return $scope.settings.columnDisplayedMainAppVersion; }},
            {key: 'MainAppVersion', visible: function () { return $scope.settings.columnDisplayedMainAppVersion; }}
        ];

        var buildVisibleReportColumns = function () {
            if (!$scope.settings || !$scope.commonSettings) {
                return [];
            }
            return REPORT_COLUMN_DEFINITIONS.filter(function (column) {
                return !!column.visible();
            }).map(function (column) {
                return column.key;
            });
        };

        // ---------------------------------------------------------------
        // Single source of truth for the table's icon-header columns - the
        // header row (ng-repeat in devices.html) and the "What do these
        // mean?" legend's column-icon list both read this exact array, so
        // a column can't show one icon in the header and a different one
        // (or none) in the legend, and the two can't silently drift out of
        // visibility sync. The body <td>s below are still written out by
        // hand (their contents differ too much per column - status dot,
        // indicator pill, configuration pill, plain text, formatted date -
        // to usefully share one generic cell template), but every one of
        // them guards on this exact same settings.columnDisplayed* flag,
        // so a column's header and its data cell always appear/disappear
        // together - the previous bug class (Configuration's cell silently
        // vanishing while its header stayed put, see configAvailable above)
        // can't recur from a header/cell condition mismatch, only from a
        // body expression actually throwing, which configAvailable's own
        // null-guard now prevents for that column specifically.
        // Column widths live in DEVICE_COLUMN_WIDTHS / DEVICE_FLEX_COLUMNS
        // below, keyed by the same `key` used here.
        // Distinct from REPORT_COLUMN_DEFINITIONS above, which is the
        // unrelated server-side export report's column list.
        // ---------------------------------------------------------------
        $scope.deviceColumns = [
            {key: 'status', icon: 'activity', labelKey: 'table.heading.device.status', sortKey: 'STATUS', visible: function () { return $scope.settings.columnDisplayedDeviceStatus; }},
            {key: 'number', icon: 'smartphone', labelKey: 'table.heading.device.device.number', sortKey: 'NUMBER', visible: function () { return $scope.settings.columnDisplayedDeviceNumber; }},
            {key: 'date', icon: 'clock', labelKey: 'table.heading.device.date', sortKey: 'LAST_UPDATE', visible: function () { return $scope.settings.columnDisplayedDeviceDate; }},
            {key: 'imei', icon: 'scan-barcode', labelKey: 'table.heading.device.imei', sortKey: 'IMEI', visible: function () { return $scope.settings.columnDisplayedDeviceImei; }},
            {key: 'phone', icon: 'phone', labelKey: 'table.heading.device.phone.number', sortKey: 'PHONE', visible: function () { return $scope.settings.columnDisplayedDevicePhone; }},
            {key: 'model', icon: 'tablet-smartphone', labelKey: 'table.heading.device.phone.model', sortKey: 'MODEL', visible: function () { return $scope.settings.columnDisplayedDeviceModel; }},
            {key: 'permissions', icon: 'shield-check', labelKey: 'table.heading.device.status.permissions', sortKey: 'PERMISSIONS', visible: function () { return $scope.settings.columnDisplayedDevicePermissionsStatus; }},
            {key: 'installations', icon: 'package-check', labelKey: 'table.heading.device.status.installation', sortKey: 'INSTALLATIONS', visible: function () { return $scope.settings.columnDisplayedDeviceAppInstallStatus; }},
            {key: 'files', icon: 'file-check', labelKey: 'table.heading.device.status.files', sortKey: 'FILES', visible: function () { return $scope.settings.columnDisplayedDeviceFilesStatus; }},
            {key: 'configuration', icon: 'sliders-horizontal', labelKey: 'table.heading.device.configuration', sortKey: 'CONFIGURATION', visible: function () { return $scope.settings.columnDisplayedDeviceConfiguration; }},
            {key: 'description', icon: 'align-left', labelKey: 'table.heading.device.desc', sortKey: 'DESCRIPTION', visible: function () { return $scope.settings.columnDisplayedDeviceDesc; }},
            {key: 'group', icon: 'folder', labelKey: 'table.heading.device.group', sortKey: 'GROUP', visible: function () { return $scope.settings.columnDisplayedDeviceGroup; }},
            {key: 'launcher-version', icon: 'layout-grid', labelKey: 'table.heading.device.launcher.version', sortKey: 'LAUNCHER_VERSION', visible: function () { return $scope.settings.columnDisplayedLauncherVersion; }},
            // No sortKey: computed in the browser from the page's data (not sortable server-side)
            {key: 'main-app-version', icon: 'app-window', labelKey: 'table.heading.device.main.app.version', visible: function () { return $scope.settings.columnDisplayedMainAppVersion; }},
            {key: 'battery', icon: 'battery-medium', labelKey: 'table.heading.device.battery.level', sortKey: 'BATTERY_LEVEL', visible: function () { return $scope.settings.columnDisplayedBatteryLevel; }},
            {key: 'default-launcher', icon: 'layers', labelKey: 'table.heading.device.default.launcher', sortKey: 'DEFAULT_LAUNCHER', visible: function () { return $scope.settings.columnDisplayedDefaultLauncher; }},
            {key: 'mdm-mode', icon: 'shield', labelKey: 'table.heading.device.mdm.mode', sortKey: 'MDM_MODE', visible: function () { return $scope.settings.columnDisplayedMdmMode; }},
            {key: 'kiosk-mode', icon: 'lock-keyhole', labelKey: 'table.heading.device.kiosk.mode', sortKey: 'KIOSK_MODE', visible: function () { return $scope.settings.columnDisplayedKioskMode; }},
            {key: 'android-version', icon: 'cpu', labelKey: 'table.heading.device.android.version', sortKey: 'ANDROID_VERSION', visible: function () { return $scope.settings.columnDisplayedAndroidVersion; }},
            {key: 'build-description', icon: 'hammer', labelKey: 'table.heading.device.build.description', sortKey: 'BUILD_DESCRIPTION', visible: function () { return $scope.settings.columnDisplayedBuildDescription; }},
            {key: 'enrollment-date', icon: 'calendar-plus', labelKey: 'table.heading.device.enrollment.date', sortKey: 'ENROLLMENT_DATE', visible: function () { return $scope.settings.columnDisplayedEnrollmentDate; }},
            {key: 'serial', icon: 'hash', labelKey: 'table.heading.device.serial', sortKey: 'SERIAL', visible: function () { return $scope.settings.columnDisplayedSerial; }},
            {key: 'mac', icon: 'network', labelKey: 'table.heading.device.mac', sortKey: 'MAC', visible: function () { return $scope.settings.columnDisplayedSerial; }},
            {key: 'public-ip', icon: 'globe', labelKey: 'table.heading.device.publicip', sortKey: 'PUBLICIP', visible: function () { return $scope.settings.columnDisplayedPublicIp; }},
            {key: 'custom1', icon: 'asterisk', labelText: function () { return $scope.commonSettings.customPropertyName1; }, sortKey: 'CUSTOM1', visible: function () { return $scope.settings.columnDisplayedCustom1 && $scope.commonSettings.customPropertyName1; }},
            {key: 'custom2', icon: 'asterisk', labelText: function () { return $scope.commonSettings.customPropertyName2; }, sortKey: 'CUSTOM2', visible: function () { return $scope.settings.columnDisplayedCustom2 && $scope.commonSettings.customPropertyName2; }},
            {key: 'custom3', icon: 'asterisk', labelText: function () { return $scope.commonSettings.customPropertyName3; }, sortKey: 'CUSTOM3', visible: function () { return $scope.settings.columnDisplayedCustom3 && $scope.commonSettings.customPropertyName3; }}
        ];

        // Stable function reference for "deviceColumns | filter:columnVisible"
        // (header ng-repeat + legend) - a fresh anonymous function inline in
        // the template would still work, but a named one here is reused
        // identically by both places that need "is this column visible".
        $scope.columnVisible = function (col) {
            return !!(col.visible && col.visible());
        };

        // Custom1/2/3's header has no fixed i18n key - its text is whatever
        // name the admin gave that custom property (commonSettings.
        // customPropertyNameN) - labelText covers that case, labelKey the
        // normal localized-string case, so the template can call this one
        // function regardless of which column it's showing.
        $scope.columnLabel = function (col) {
            if (col.labelText) {
                return col.labelText() || '';
            }
            return localization.localize(col.labelKey);
        };

        // Full tooltip/aria-label text: "Device number — click to sort" for
        // a sortable column, just the plain name otherwise (every column in
        // deviceColumns is currently sortable, but this doesn't assume it).
        $scope.columnTooltip = function (col) {
            var label = $scope.columnLabel(col);
            if (!col.sortKey) {
                return label;
            }
            return label + ' — ' + localization.localize('devices.header.sort.hint');
        };

        // Desktop (>700px) column sizing for the table-layout:fixed devices
        // table. Compact columns (checkbox, status, icons, dates, versions,
        // actions) get a fixed pixel width. The text columns in
        // DEVICE_FLEX_COLUMNS get no width at all, so the fixed-layout
        // algorithm splits whatever is left of the table's width evenly
        // between them - on a wide screen long configuration/group names
        // show in full. A fixed table never shrinks an explicit width, and a
        // width-less column gets 0px once there's no leftover space, so the
        // table also carries a min-width (deviceTableStyle) of every visible
        // fixed width plus DEVICE_FLEX_COLUMN_MIN per text column: below
        // that the wrapper scrolls horizontally instead of collapsing them.
        // Keys match deviceColumns above; 'check' and 'actions' are the two
        // non-repeated columns.
        var DEVICE_COLUMN_WIDTHS = {
            'check': 44,
            'status': 120,
            'date': 130,
            'permissions': 64,
            'installations': 64,
            'files': 64,
            'launcher-version': 110,
            'main-app-version': 120,
            'battery': 90,
            'default-launcher': 72,
            'mdm-mode': 72,
            'kiosk-mode': 72,
            'android-version': 110,
            'build-description': 110,
            'enrollment-date': 130,
            'custom1': 140,
            'custom2': 140,
            'custom3': 140,
            'actions': 100
        };
        // Device number, IMEI, phone, serial, MAC and IP are identifiers: never
        // truncated - each is sized to its longest value on the page
        // (identifierColumnWidth below), not part of these flex columns.
        var DEVICE_FLEX_COLUMNS = ['model', 'description', 'group'];
        var DEVICE_FLEX_COLUMN_MIN = 180;

        // Configuration is never truncated: its column is a fixed width
        // sized to the longest configuration name on the current page
        // (floor DEVICE_FLEX_COLUMN_MIN), so the remaining flex columns
        // (Description, Group, ...) are the ones that give up space, and
        // when nothing fits the table's min-width grows and the wrapper
        // scrolls horizontally instead. Measured with a canvas in the
        // page's own font: the pill is 600 14px text (main.css's global
        // `* { font-size: 14px }` reaches the text <span> and overrides
        // the pill's own 12px - this measures what actually renders) + 39px of chrome
        // (10px padding each side, 14px icon, 5px gap - .devices-config-
        // pill), the no-permission fallback is plain cell text, and the
        // cell adds 24px of padding (.devices-page .modern-responsive-
        // table td). Cached per devices array, re-measured once web fonts
        // finish loading so the first (fallback-font) measurement can't
        // stick.
        var CONFIG_PILL_CHROME = 39;
        var CONFIG_CELL_PADDING = 24;
        var configWidthCache = {devices: null, width: DEVICE_FLEX_COLUMN_MIN};
        var measureCanvas = null;

        var measureText = function (text, font) {
            measureCanvas = measureCanvas || document.createElement('canvas');
            var ctx = measureCanvas.getContext('2d');
            ctx.font = font;
            return ctx.measureText(text).width;
        };

        var configColumnWidth = function () {
            if (configWidthCache.devices === $scope.devices) {
                return configWidthCache.width;
            }
            var bodyStyle = window.getComputedStyle(document.body);
            var family = bodyStyle.fontFamily;
            var pill = $scope.hasPermission('configurations');
            var widest = 0;
            angular.forEach($scope.devices || [], function (device) {
                if (device.configuration && device.configuration.name) {
                    var w = pill
                        ? measureText(device.configuration.name, '600 14px ' + family) + CONFIG_PILL_CHROME
                        : measureText(device.configuration.name, bodyStyle.fontSize + ' ' + family);
                    widest = Math.max(widest, w);
                }
            });
            configWidthCache = {
                devices: $scope.devices,
                width: Math.max(DEVICE_FLEX_COLUMN_MIN, Math.ceil(widest) + CONFIG_CELL_PADDING + 6)
            };
            return configWidthCache.width;
        };

        if (document.fonts && document.fonts.ready) {
            document.fonts.ready.then(function () {
                configWidthCache = {devices: null, width: DEVICE_FLEX_COLUMN_MIN};
                $scope.$applyAsync();
            });
        }

        // Identifier columns: never truncated. Each is a fixed width sized to
        // its longest value on the current page (floor IDENTIFIER_COLUMN_MIN),
        // measured the same way as the Configuration column above; when the
        // table gets wider than the card, the card scrolls horizontally.
        // Device number renders in the page font, bold (<strong>); the others
        // in the monospace .devices-id-value font (dashboard.css) - both
        // fonts here must match those rules.
        var IDENTIFIER_COLUMN_MIN = 140;
        var IDENTIFIER_CELL_PADDING = 24 + 6; // td padding (12px each side) + rounding slack
        var IDENTIFIER_MONO_FONT = '14px "SFMono-Regular", Consolas, "Liberation Mono", Menlo, monospace';
        var IDENTIFIER_COLUMNS = {
            'number': {mono: false, text: function (device) { return device.number; }},
            'imei': {mono: true, text: function (device) { return device.displayedIMEI; }},
            'phone': {mono: true, text: function (device) { return device.displayedPhone; }},
            'serial': {mono: true, text: function (device) { return $scope.getSerial(device); }},
            'mac': {mono: true, text: function (device) { return $scope.getMac(device); }},
            'public-ip': {mono: true, text: function (device) { return $scope.formatIp(device.publicIp); }}
        };
        var identifierWidthCache = {devices: null, widths: {}};

        var identifierColumnWidth = function (key) {
            if (identifierWidthCache.devices !== $scope.devices) {
                identifierWidthCache = {devices: $scope.devices, widths: {}};
            }
            if (identifierWidthCache.widths[key] === undefined) {
                var column = IDENTIFIER_COLUMNS[key];
                var font = column.mono ? IDENTIFIER_MONO_FONT
                    : '700 14px ' + window.getComputedStyle(document.body).fontFamily;
                var widest = 0;
                angular.forEach($scope.devices || [], function (device) {
                    var text = column.text(device);
                    if (text) {
                        widest = Math.max(widest, measureText(String(text), font));
                    }
                });
                identifierWidthCache.widths[key] = Math.max(IDENTIFIER_COLUMN_MIN,
                    Math.ceil(widest) + IDENTIFIER_CELL_PADDING);
            }
            return identifierWidthCache.widths[key];
        };

        if (document.fonts && document.fonts.ready) {
            document.fonts.ready.then(function () {
                identifierWidthCache = {devices: null, widths: {}};
                $scope.$applyAsync();
            });
        }

        var columnWidth = function (key) {
            if (key === 'configuration') {
                return configColumnWidth();
            }
            if (IDENTIFIER_COLUMNS[key]) {
                return identifierColumnWidth(key);
            }
            return DEVICE_COLUMN_WIDTHS[key];
        };

        // IPv6/IPv4 loopback shown as "localhost" (raw value in the tooltip),
        // same as the Audit page - display only.
        var LOCALHOST_IPS = {'0:0:0:0:0:0:0:1': true, '::1': true, '127.0.0.1': true};
        $scope.formatIp = function (ip) {
            return ip && LOCALHOST_IPS[ip] ? localization.localize('devices.ip.localhost') : ip;
        };

        $scope.deviceTableStyle = function () {
            var total = 0;
            if ($scope.hasPermission('edit_devices')) {
                total += DEVICE_COLUMN_WIDTHS.check + DEVICE_COLUMN_WIDTHS.actions;
            }
            angular.forEach($scope.deviceColumns, function (col) {
                if ($scope.columnVisible(col)) {
                    total += DEVICE_FLEX_COLUMNS.indexOf(col.key) >= 0 ? DEVICE_FLEX_COLUMN_MIN : (columnWidth(col.key) || 0);
                }
            });
            return {'min-width': total + 'px'};
        };

        // Header cell style: fixed width for compact columns and the
        // content-sized Configuration column (flex columns stay width-less,
        // see above) plus the cumulative sticky offset for the left-sticky
        // Status/Device number columns.
        $scope.deviceColumnStyle = function (key) {
            var style = {};
            var width = columnWidth(key);
            if (width) {
                style.width = width + 'px';
            }
            if (key === 'check' || key === 'status' || key === 'number') {
                style.left = $scope.stickyLeftOffset(key) + 'px';
            }
            return style;
        };

        // One-line "A, B, C" for the Group cell and its tooltip - a cell
        // never wraps on desktop, so one name per line would just be clipped.
        $scope.deviceGroupNames = function (device) {
            return (device.groups || []).map(function (group) {
                return group.name;
            }).join(', ');
        };

        // Left-sticky columns (checkbox, Status, Device number) need a
        // cumulative pixel offset so they sit side by side instead of
        // overlapping. Only checkbox and Status ever precede another sticky
        // column, and both are always rendered at their one fixed width
        // (DEVICE_COLUMN_WIDTHS) or not at all, so a running total of
        // whichever precede the column being asked about is always exact -
        // Device number being a flexible-width column doesn't matter, since
        // nothing sticky sits to its right.
        $scope.stickyLeftOffset = function (key) {
            var left = 0;
            if ($scope.hasPermission('edit_devices')) {
                if (key === 'check') {
                    return left;
                }
                left += DEVICE_COLUMN_WIDTHS.check;
            }
            if ($scope.settings && $scope.settings.columnDisplayedDeviceStatus) {
                if (key === 'status') {
                    return left;
                }
                left += DEVICE_COLUMN_WIDTHS.status;
            }
            return left;
        };

        // Only the rightmost of the three left-sticky columns that's
        // actually visible gets the edge shadow (and, via the same class,
        // is the one app-scroll-edge-shadow's conditional box-shadow in
        // dashboard.css targets) - whichever of checkbox/Status/Device
        // number that is changes as columns are toggled on/off.
        $scope.isLastStickyLeft = function (key) {
            var visible = [];
            if ($scope.hasPermission('edit_devices')) {
                visible.push('check');
            }
            if ($scope.settings && $scope.settings.columnDisplayedDeviceStatus) {
                visible.push('status');
            }
            if ($scope.settings && $scope.settings.columnDisplayedDeviceNumber) {
                visible.push('number');
            }
            return visible.length > 0 && visible[visible.length - 1] === key;
        };

        var downloadDeviceReport = function (resourceAction, fileExtension) {
            if ($scope.exportingReport) {
                return;
            }
            $scope.exportingReport = true;

            var request = buildSearchRequest();
            request.columns = buildVisibleReportColumns();
            if ($scope.commonSettings) {
                request.custom1Label = $scope.commonSettings.customPropertyName1;
                request.custom2Label = $scope.commonSettings.customPropertyName2;
                request.custom3Label = $scope.commonSettings.customPropertyName3;
            }

            resourceAction(request, function (response) {
                $scope.exportingReport = false;

                var downloadableBlob = URL.createObjectURL(response.response);
                var dateStr = $filter('date')(new Date(), 'yyyy-MM-dd');

                var link = document.createElement('a');
                link.href = downloadableBlob;
                link.download = 'devices-report-' + dateStr + '.' + fileExtension;

                document.body.appendChild(link);
                link.click();
                document.body.removeChild(link);
            }, function () {
                $scope.exportingReport = false;
                alertService.onRequestFailure();
            });
        };

        $scope.exportExcel = function () {
            downloadDeviceReport(deviceService.exportDevicesExcel, 'xlsx');
        };

        $scope.exportPdf = function () {
            downloadDeviceReport(deviceService.exportDevicesPdf, 'pdf');
        };

        $scope.showQrCode = function (device) {
            // Workaround against AngularJS bug!
            var number = device.number.replace(/\//g, "~2F");
            var url = device.configuration.baseUrl + "/#/qr/" + device.configuration.qrCodeKey + "/" + number;
            $window.open(url, "_self");
        };

        $scope.interval = $interval(function () {
            $scope.search(true);
        }, 60 * 1000);
        $scope.$on('$destroy', function () {
            if ($scope.interval) $interval.cancel($scope.interval);
        });

        $scope.selectAll = function () {
            if ($scope.devices) {
                for (var i = 0; i < $scope.devices.length; i++) {
                    $scope.devices[i].selected = $scope.selection.all;
                }
            }
        };

        $scope.isNotSelected = function () {
            if ($scope.devices) {
                for (var i = 0; i < $scope.devices.length; i++) {
                    if ($scope.devices[i].selected) {
                        return false;
                    }
                }
            }

            return true;
        };

        const updateTime = 2 * 60 * 60 * 1000;
        $scope.getDeviceIndicatorImage = function (device) {
            if (device.statusCode) {
                return "images/circle-" + device.statusCode + ".png";
            } else {
                // This is an old approach but it is left for now just in case
                if ((new Date().getTime() - device.lastUpdate) < updateTime) {
                    return 'images/online.png';
                } else if ((new Date().getTime() - device.lastUpdate) < (2 * updateTime)) {
                    return 'images/away.png';
                } else {
                    return 'images/offline.png';
                }
            }
        };

        $scope.calculateStatusText = function (device) {
            if (device.lastUpdateDate.getTime() == 0) {
                return localization.localize('devices.date.unknown');
            }
            var res = '';
            var offlineDelay = (Date.now() - device.lastUpdateDate.getTime()) / 60000;
            if (offlineDelay < 60) {
                res = Math.round(offlineDelay) + " " + localization.localize('form.devices.status.minutes');
            } else if (offlineDelay < 1440) {
                res = Math.round(offlineDelay / 60) + " " + localization.localize('form.devices.status.hours');
            } else if (offlineDelay < 10080) {
                res = Math.round(offlineDelay / 1440) + " " + localization.localize('form.devices.status.days');
            } else if (offlineDelay < 43200) {
                res = Math.round(offlineDelay / 10080) + " " + localization.localize('form.devices.status.weeks');
            } else if (offlineDelay < 525600) {
                res = Math.round(offlineDelay / 43200) + " " + localization.localize('form.devices.status.months');
            } else {
                res = Math.round(offlineDelay / 525600) + " " + localization.localize('form.devices.status.years');
            }
            res += ' ' + localization.localize('form.devices.status.ago') + "\n" +
                $filter('date')(device.lastUpdateDate, 'yyyy/MM/dd HH:mm:ss');
            return res;
        };

        // Presentation-only helpers for the redesigned status dot/pills - map the
        // exact same statusCode/image-path values getDeviceIndicatorImage and the
        // 3 getDevice*IndicatorImage functions already compute onto a CSS class
        // instead of an <img src>, without changing what they compute.
        $scope.deviceStatusClass = function (device) {
            if (device.statusCode === 'green') return 'devices-status-dot-online';
            if (device.statusCode === 'yellow') return 'devices-status-dot-idle';
            if (device.statusCode === 'red') return 'devices-status-dot-offline';
            var elapsed = new Date().getTime() - device.lastUpdate;
            if (elapsed < updateTime) return 'devices-status-dot-online';
            if (elapsed < 2 * updateTime) return 'devices-status-dot-idle';
            return 'devices-status-dot-offline';
        };

        $scope.deviceStatusLabel = function (device) {
            var cls = $scope.deviceStatusClass(device);
            if (cls === 'devices-status-dot-online') return localization.localize('devices.tile.online');
            if (cls === 'devices-status-dot-idle') return localization.localize('devices.tile.idle');
            return localization.localize('devices.tile.offline');
        };

        $scope.indicatorClass = function (imagePath) {
            if (imagePath === 'images/online.png') return 'devices-indicator-ok';
            if (imagePath === 'images/away.png') return 'devices-indicator-pending';
            return 'devices-indicator-problem';
        };

        $scope.indicatorGlyph = function (imagePath) {
            if (imagePath === 'images/online.png') return 'glyphicon-ok';
            if (imagePath === 'images/away.png') return 'glyphicon-minus';
            return 'glyphicon-remove';
        };

        $scope.hasAnySearchOrFilter = function () {
            return !!($scope.searchParams.searchValue) ||
                $scope.selection.groupId !== -1 ||
                $scope.selection.configurationId !== -1 ||
                $scope.activeFilterCount() > 0;
        };

        // Gets the info on the device parsed from the JSON-string taken from "info" attribute of the device
        $scope.getDeviceInfo = function (device) {
            return device.info;
        };

        $scope.getDeviceModel = function (device) {
            var info = $scope.getDeviceInfo(device);
            if (info) {
                return info.model;
            } else {
                return localization.localize("devices.model.unknown");
            }
        };

        $scope.getDevicePermissionIndicatorImage = function (device) {
            var info = $scope.getDeviceInfo(device);
            if (info) {
                if (info.kioskMode === true || device.configuration.permissiveMode === true) {
                    // Do not check permissions in kiosk mode
                    return 'images/online.png';
                }
                var permissions = info.permissions[0] + info.permissions[1] + info.permissions[2];
                if (permissions === 0) {
                    return 'images/offline.png';
                } else if (permissions < 3) {
                    return 'images/away.png';
                } else {
                    return 'images/online.png';
                }
            } else {
                return 'images/offline.png';
            }
        };

        $scope.getDevicePermissionTitle = function (device) {
            var info = $scope.getDeviceInfo(device);
            if (info) {
                if (info.kioskMode === true) {
                    // Do not check permissions in kiosk mode
                    return localization.localize('devices.permissions.all');
                }
                var permissions = info.permissions[0] + info.permissions[1] + info.permissions[2];
                if (permissions === 3) {
                    return localization.localize('devices.permissions.all');
                } else {
                    var title = '';
                    for (var i = 0; i < info.permissions.length; i++) {
                        if (info.permissions[i] !== 1) {
                            if (i === 0) {
                                title = title + localization.localize('devices.permissions.not.as.device.admin');
                            } else if (i === 1) {
                                title = title + localization.localize('devices.permissions.window.overlap.prohibited');
                            } else {
                                title = title + localization.localize('devices.permissions.history.access.prohibited');
                            }
                            title += '\n';
                        }
                    }

                    if (title.lastIndexOf('\n') === title.length - 1) {
                        title = title.substring(0, title.lastIndexOf('\n'));
                    }

                    return title;
                }
            } else {
                return localization.localize('devices.unknown');
            }
        };

        $scope.getDeviceApplicationsIndicatorImage = function (device) {
            var applications = $scope.getDeviceApplicationsStatus(device);
            if (applications) {

                var correctCount = 0;
                var incorrectCount = 0;
                var notInstalledCount = 0;
                var removedCount = 0;
                var length = 0;
                for (var i = 0; i < applications.length; i++) {
                    if (applications[i].status !== undefined) {
                        length++;
                        if (applications[i].status === 2) {
                            incorrectCount++;
                        }
                        if (applications[i].status === 3) {
                            correctCount++;
                        }
                        if (applications[i].status === 1) {
                            notInstalledCount++;
                        }
                        if (applications[i].status === 4) {
                            removedCount++;
                        }
                    }
                }

                if (correctCount === length) {
                    return 'images/online.png';
                } else if (notInstalledCount > 0) {
                    return 'images/offline.png';
                } else {
                    return 'images/away.png';
                }
            } else {
                return 'images/offline.png';
            }
        };

        $scope.getDeviceApplicationsTitle = function (device) {
            var applications = $scope.getDeviceApplicationsStatus(device);
            if (applications) {
                var title = '';

                for (var j = 0; j < applications.length; j++) {
                    if (applications[j].status === 1) {
                        let localizedText = localization.localize('devices.app.not.installed').replace('${applicationName}', applications[j].name);
                        title = title + localizedText;
                        if (applications[j].version !== '0') {
                            let localizedText = localization.localize('devices.app.version.available').replace('${applicationVersion}', applications[j].version);
                            title += localizedText;
                        }
                        title += '\n';
                    } else if (applications[j].status === 4) {
                        let localizedText = localization.localize('devices.app.installed').replace('${applicationName}', applications[j].name);
                        let localizedText2 = localization.localize('devices.app.needs.removal').replace('${applicationVersion}', (applications[j].installedVersion ? ' ' + applications[j].installedVersion : ""));
                        title = title + localizedText + localizedText2;
                        title += '\n';
                    } else if (applications[j].status === 2) {
                        let localizedText = localization.localize('devices.app.installed.and.version.available')
                            .replace('${applicationName}', applications[j].name)
                            .replace('${applicationInstalledVersion}', applications[j].installedVersion)
                            .replace('${applicationVersionAvailable}', applications[j].version);
                        title = title + localizedText;
                        title += '\n';
                    }
                }

                if (title.lastIndexOf('\n') === title.length - 1) {
                    title = title.substring(0, title.lastIndexOf('\n'));
                }

                return title;
            } else {
                return localization.localize('devices.unknown');
            }

        };

        function areVersionsEqual(v1, v2) {
            var v1d = (v1 || "").replace(/[^\d.]/g, "");
            var v2d = (v2 || "").replace(/[^\d.]/g, "");
            return v1d === v2d;
        }

        function isVersionUpToDate(installed, required) {
            return utils.compareVersions(installed, required) >= 0;
        }

        $scope.getDeviceLauncherVersion = function (device) {
            var info = $scope.getDeviceInfo(device);
            if (info) {
                if (device.launcherPkg) {
                    var deviceLauncherApp = info.applications.find(function (deviceApp) {
                        return deviceApp.pkg === device.launcherPkg;
                    });
                    if (deviceLauncherApp) {
                        return deviceLauncherApp.version;
                    }
                }
            }

            return null;
        };

        // "Main app version" column: the device configuration's reporting-only main app
        // (configuration.mainActiveAppId), compared like the launcher version - installed
        // version from the apps the device reports, required version from the
        // configuration's app list. All from data already loaded for the page.
        // Returns null (shows "—") when there is no main app or the device never reported apps.
        // Cached per device (watched by ng-if: a fresh object on every digest would never
        // settle); recomputed only when the device's configuration, main app or info changes.
        $scope.getDeviceMainApp = function (device) {
            var configuration = device.configuration;
            var cache = device.$$mainAppCell;
            if (cache && cache.configuration === configuration && cache.info === device.info &&
                cache.appId === (configuration && configuration.mainActiveAppId)) {
                return cache.result;
            }
            var result = computeDeviceMainApp(device);
            device.$$mainAppCell = {configuration: configuration, info: device.info,
                appId: configuration && configuration.mainActiveAppId, result: result};
            return result;
        };

        var computeDeviceMainApp = function (device) {
            var configuration = device.configuration;
            if (!configuration || !configuration.mainActiveAppId) {
                return null;
            }
            var app = (configuration.applications || []).find(function (a) {
                return a.id === configuration.mainActiveAppId && a.selected;
            });
            if (!app) {
                return null;
            }
            var info = $scope.getDeviceInfo(device);
            if (!info || !info.applications || info.applications.length === 0) {
                return null;
            }
            var installed = info.applications.find(function (deviceApp) {
                return deviceApp.pkg === app.pkg;
            });
            // Required only while the app is set to be installed (action 1)
            var required = app.action == 1 && app.version && app.version !== '0' ? app.version : null;
            var installedVersion = installed ? installed.version : null;
            var tooltip = localization.localize('devices.main.app.tooltip')
                .replace('${name}', app.name)
                .replace('${pkg}', app.pkg)
                .replace('${installed}', installedVersion || localization.localize('devices.main.app.not.installed'))
                .replace('${required}', required || '—');
            return {
                text: installed ? installedVersion : localization.localize('devices.main.app.not.installed'),
                mismatch: !installed || (required !== null && installedVersion !== required),
                tooltip: tooltip
            };
        };

        $scope.getDeviceBatteryLevel = function (device) {
            var info = $scope.getDeviceInfo(device);
            if (info && info.batteryLevel) {
                return info.batteryLevel + '%';
            }

            return null;
        };

        $scope.getIsDefaultLauncher = function (device) {
            var info = $scope.getDeviceInfo(device);
            if (info) {
                if (info.defaultLauncher === true) {
                    return localization.localize('yes');
                } else if (info.defaultLauncher === false) {
                    return localization.localize('no');
                }
            }

            return null;
        };

        $scope.getIsMdmMode = function (device) {
            var info = $scope.getDeviceInfo(device);
            if (info) {
                if (info.mdmMode === true) {
                    return localization.localize('yes');
                } else if (info.defaultLauncher === false) {
                    return localization.localize('no');
                }
            }

            return null;
        };

        $scope.isKioskMode = function (device) {
            var info = $scope.getDeviceInfo(device);
            if (info) {
                if (info.kioskMode === true) {
                    return localization.localize('yes');
                }
            }

            return null;
        };

        $scope.isBackgroundMode = function (device) {
            var info = $scope.getDeviceInfo(device);
            if (info) {
                if (info.defaultLauncher === false) {
                    return localization.localize('yes');
                }
            }

            return null;
        };

        $scope.getAndroidVersion = function (device) {
            var info = $scope.getDeviceInfo(device);
            if (info) {
                return info.androidVersion;
            }

            return null;
        };
        
        $scope.getBuildDescription = function (device) {
            var info = $scope.getDeviceInfo(device);
            if (info) {
                return info.buildDescription;
            }

            return null;
        };

        $scope.getSerial = function (device) {
            var info = $scope.getDeviceInfo(device);
            if (info) {
                return info.serial;
            }

            return null;
        };

        $scope.getMac = function (device) {
            var info = $scope.getDeviceInfo(device);
            if (info) {
                return info.mac;
            }

            return null;
        };

        $scope.getDeviceLauncherVersionColor = function (device) {
            var info = $scope.getDeviceInfo(device);
            if (info) {
                if (device.launcherPkg && device.launcherVersion !== '0') {
                    var deviceLauncherApp = info.applications.find(function (deviceApp) {
                        return deviceApp.pkg === device.launcherPkg;
                    });
                    if (deviceLauncherApp && (deviceLauncherApp.version !== device.launcherVersion)) {
                        return 'red';
                    }
                }
            }

            return 'inherit';
        };

        $scope.getDeviceFilesStatus = function (device) {
            var info = $scope.getDeviceInfo(device);
            if (info) {
                var configFiles = device.configuration.files;

                for (var j = 0; j < configFiles.length; j++) {
                    configFiles[j].status = 3; // Good

                    let deviceFiles = (info.files || []);
                    let foundOnDevice = false;
                    for (var i = 0; i < deviceFiles.length; i++) {
                        if (deviceFiles[i].path === configFiles[j].path) {
                            foundOnDevice = true;
                            // if (configFiles[j].remove !== deviceFiles[i].remove) {
                            //     configFiles[j].status = 4; // Remove flag mismatches
                            // } else
                            if (configFiles[j].lastUpdate !== deviceFiles[i].lastUpdate
                                && Math.abs(configFiles[j].lastUpdate - deviceFiles[i].lastUpdate) > 1 * 60 * 60 * 1000) {
                                configFiles[j].status = 2; // lastUpdate mismatches
                                configFiles[j].lastUpdateDiff = Math.abs(configFiles[j].lastUpdate - deviceFiles[i].lastUpdate);
                            }
                            break;
                        }
                    }
                    if (!foundOnDevice && configFiles[j].remove === false) {
                        configFiles[j].status = 1; // Not installed
                    }
                }

                return configFiles;
            } else {
                return null;
            }
        };

        $scope.getDeviceFilesIndicatorImage = function (device) {
            var files = $scope.getDeviceFilesStatus(device);
            if (files) {

                var correctCount = 0;
                var incorrectCount = 0;
                var notInstalledCount = 0;
                var removedCount = 0;
                var length = 0;
                for (var i = 0; i < files.length; i++) {
                    if (files[i].status !== undefined) {
                        length++;
                        if (files[i].status === 2) {
                            incorrectCount++;
                        }
                        if (files[i].status === 3) {
                            correctCount++;
                        }
                        if (files[i].status === 1) {
                            notInstalledCount++;
                        }
                        if (files[i].status === 4) {
                            removedCount++;
                        }
                    }
                }

                if (correctCount === length) {
                    return 'images/online.png';
                } else if (notInstalledCount > 0) {
                    return 'images/offline.png';
                } else {
                    return 'images/away.png';
                }
            } else {
                return 'images/offline.png';
            }
        };

        $scope.getDeviceFilesTitle = function (device) {
            var files = $scope.getDeviceFilesStatus(device);
            if (files) {
                var title = '';

                for (var j = 0; j < files.length; j++) {
                    if (files[j].status === 1) {
                        let localizedText = localization.localize('devices.file.not.installed').replace('${file}', files[j].path);
                        title = title + localizedText;
                        title += '\n';
                        // } else if (files[j].status === 4) {
                        //     let localizedText = localization.localize('devices.app.installed').replace('${applicationName}', files[j].name);
                        //     let localizedText2 = localization.localize('devices.app.needs.removal').replace('${applicationVersion}', (files[j].installedVersion ? ' ' + files[j].installedVersion : ""));
                        //     title = title + localizedText + localizedText2;
                        //     title += '\n';
                    } else if (files[j].status === 2) {
                        let localizedText = localization.localize('devices.file.lastUpdate.differs')
                            .replace('${file}', files[j].path)
                            .replace('${diff}', parseInt(files[j].lastUpdateDiff / 1000 / 60));
                        title = title + localizedText;
                        title += '\n';
                    }
                }

                if (title.lastIndexOf('\n') === title.length - 1) {
                    title = title.substring(0, title.lastIndexOf('\n'));
                }

                return title;
            } else {
                return localization.localize('devices.unknown');
            }

        };


        // Gets the status of the configuration applications for the device. Checks which applications are not installed
        // on device (sets status = 1), which are installed but have their version mismatching (sets status = 2) and
        // which are installed and have their versions matching (sets status = 3). If application is installed on device
        // but is marked as removed in configuration then sets status = 4
        $scope.getDeviceApplicationsStatus = function (device) {
            var info = $scope.getDeviceInfo(device);
            if (info) {
                var configApplications = device.configuration.applications;

                for (var j = 0; j < configApplications.length; j++) {
                    // Applications without URL are system apps and they are not checked
                    if (configApplications[j].selected && configApplications[j].url) {
                        configApplications[j].status = 3; // Good

                        let deviceApplications = info.applications;
                        let foundOnDevice = false;
                        for (var i = 0; i < deviceApplications.length; i++) {
                            if (deviceApplications[i].pkg === configApplications[j].pkg) {
                                foundOnDevice = true;
                                if (configApplications[j].action == '2') {
                                    if (configApplications[j].version === deviceApplications[i].version) {
                                        configApplications[j].installedVersion = deviceApplications[i].version;
                                        configApplications[j].status = 4; // Needs to be removed
                                    }
                                } else if (configApplications[j].version !== '0' && !configApplications[j].skipVersion
                                    && !isVersionUpToDate(deviceApplications[i].version, configApplications[j].version)) {
                                    configApplications[j].installedVersion = deviceApplications[i].version;
                                    configApplications[j].status = 2; // Version mismatch
                                }
                                break;
                            }
                        }
                        if (!foundOnDevice && configApplications[j].action != '2') {
                            configApplications[j].status = 1; // Not installed
                        }
                    }
                }

                return configApplications;
            } else {
                return null;
            }
        };

        $scope.openBulkUpdateModal = function () {
            var count = $scope.selectedDeviceCount();
            if (count === 0) {
                return;
            }
            var modalInstance = $modal.open({
                templateUrl: 'app/components/main/view/modal/device.update.html',
                controller: 'DeviceUpdateModalController',
                resolve: {
                    devices: function () {
                        return $scope.devices;
                    }
                }
            });

            modalInstance.result.then(function () {
                alertService.success(localization.localize('devices.bulk.config.success').replace('${count}', count));
                $scope.clearSelection();
                $scope.search();
            });
        };

        $scope.openBulkGroupModal = function () {
            var count = $scope.selectedDeviceCount();
            if (count === 0) {
                return;
            }
            var modalInstance = $modal.open({
                templateUrl: 'app/components/main/view/modal/device.group.html',
                controller: 'DeviceGroupModalController',
                resolve: {
                    devices: function () {
                        return $scope.devices;
                    }
                }
            });

            modalInstance.result.then(function () {
                alertService.success(localization.localize('devices.bulk.group.success').replace('${count}', count));
                $scope.clearSelection();
                $scope.search();
            });
        };

        $scope.confirmBulkDelete = function () {
            var count = $scope.selectedDeviceCount();
            if (count === 0) {
                return;
            }
            var modalInstance = $modal.open({
                templateUrl: 'app/components/main/view/modal/device.bulkDelete.html',
                controller: 'DeviceBulkDeleteModalController',
                resolve: {
                    devices: function () {
                        return $scope.devices;
                    },
                    count: function () {
                        return count;
                    }
                }
            });

            modalInstance.result.then(function () {
                alertService.success(localization.localize('devices.bulk.delete.success').replace('${count}', count));
                $scope.clearSelection();
                $scope.search();
                // Reload settings because the device amount may be changed
                loadCommonSettings();
            });
        };

        $scope.editDevice = function (device) {
            var modalInstance = $modal.open({
                templateUrl: 'app/components/main/view/modal/device.html',
                controller: 'DeviceModalController',
                windowClass: 'app-modal-wide',
                resolve: {
                    device: function () {
                        return device;
                    },
                    settings: function () {
                        return $scope.commonSettings;
                    }
                }
            });

            modalInstance.result.then(function () {
                $scope.search();
                // Reload settings because the device amount may be changed
                loadCommonSettings();
            });
        };

        $scope.addDevicesBatch = function (device) {
            var modalInstance = $modal.open({
                templateUrl: 'app/components/main/view/modal/batchDevice.html',
                controller: 'DeviceModalController',
                windowClass: 'app-modal-wide',
                resolve: {
                    device: function () {
                        return device;
                    },
                    settings: function () {
                        return $scope.commonSettings;
                    }
                }
            });
        };


        $scope.removeDevice = function (device) {
            let localizedText = localization.localize('question.delete.device').replace('${deviceNumber}', device.number);
            confirmModal.getUserConfirmation(localizedText, function () {
                deviceService.removeDevice({ id: device.id }, function () {
                    $scope.search();
                    // Reload settings because the device amount may be changed
                    loadCommonSettings();
                });
            });
        };

        $scope.notifyPluginOnDevice = function (plugin, device) {
            $rootScope.$emit('plugin-' + plugin.identifier + '-device-selected', device);
        };

        // Icon for each plugin's row-actions-menu entry, keyed by the same
        // plugin.identifier notifyPluginOnDevice above switches on - falls
        // back to a generic "info" glyph for any plugin not in this list
        // rather than rendering nothing for one we don't know about.
        var PLUGIN_MENU_ICONS = {
            deviceinfo: 'info',
            devicelog: 'scroll-text',
            messaging: 'message-square',
            push: 'send'
        };
        $scope.pluginMenuIcon = function (plugin) {
            return (plugin && PLUGIN_MENU_ICONS[plugin.identifier]) || 'info';
        };

        $scope.editConfiguration = function (configuration) {
            $state.transitionTo('configEditor', { "id": configuration.id });
        };

        $scope.manageApplicationSettings = function (device) {
            var modalInstance = $modal.open({
                templateUrl: 'app/components/main/view/modal/device.applicationSettings.html',
                controller: 'DeviceApplicationSettingsModalController',
                size: 'lg',
                resolve: {
                    device: function () {
                        return device;
                    }
                }
            });

            modalInstance.result.then(function () {
            });
        };

        $scope.restartDevice = function (device) {
            let localizedText = localization.localize('question.restart.device').replace('${deviceNumber}', device.number);
            confirmModal.getUserConfirmation(localizedText, function () {
                $scope.message = {
                    scope: "device",
                    deviceNumber: device.number,
                    groupId: "",
                    configurationId: "",
                    messageType: "reboot",
                    customMessageType: "",
                    payload: ""
                };

                $http.post(
                    "rest/plugins/push/private/send",
                    $scope.message,
                    {
                        headers: {
                            "Content-Type": "application/json;charset=UTF-8",
                        }
                    }
                ).then(function (response) {
                    $scope.loading = false;
                    if (response.data.status === "OK") {
                        console.log("Device " + device.number + " restart message sent successfully.");
                        alertService.success('Device restart message sent successfully.');
                    } else {
                        console.error("Failed to send device restart message to " + device.number + ".");
                        alertService.error('Failed to send device restart message.');
                    }

                }, function () {
                    $scope.loading = false;
                    alertService.onRequestFailure();
                });
            });
        };

        pluginService.getAvailablePlugins(function (response) {
            if (response.status === 'OK') {
                if (response.data) {
                    $scope.plugins = response.data.filter(function (plugin) {
                        return plugin.enabledForDevice
                            && plugin.functionsViewTemplate
                            && (!plugin.deviceFunctionsPermission
                                || authService.hasPermission(plugin.deviceFunctionsPermission));
                    });
                }
            }
        });

        $scope.init();
    })
    .controller('DeviceUpdateModalController', function ($scope, $modalInstance, configurationService, deviceService, localization, devices) {
        $scope.device = {};
        $scope.configSearchText = '';
        $scope.saving = false;
        $scope.errorMessage = undefined;
        $scope.selectedCount = devices.filter(function (d) { return d.selected; }).length;

        configurationService.getAllConfigNames(function (response) {
            $scope.device.configurationId = response.data[0].id;
            $scope.configurations = response.data;
        });

        $scope.save = function () {
            if ($scope.saving) {
                return;
            }
            var ids = [];
            for (var i = 0; i < devices.length; i++) {
                if (devices[i].selected) {
                    ids.push(devices[i].id);
                }
            }

            $scope.errorMessage = undefined;
            $scope.saving = true;
            var device = { 'ids': ids, configurationId: $scope.device.configurationId };
            deviceService.updateDevice(device, function () {
                $scope.saving = false;
                $modalInstance.close();
            }, function () {
                $scope.saving = false;
                $scope.errorMessage = localization.localize('error.request.failure');
            });
        };

        $scope.closeModal = function () {
            if (!$scope.saving) {
                $modalInstance.dismiss();
            }
        }
    })
    .controller('DeviceGroupModalController', function ($scope, $modalInstance, groupService, deviceService, localization, devices) {
        $scope.device = {};
        $scope.groupAction = 'set';
        $scope.saving = false;
        $scope.errorMessage = undefined;
        $scope.selectedCount = devices.filter(function (d) { return d.selected; }).length;

        groupService.getAllGroups(function (response) {
            $scope.groups = response.data;
            $scope.groupsList = response.data.map(function (group) {
                return { id: group.id, label: group.name };
            });
        });

        $scope.groupsSelection = [];

        $scope.save = function () {
            if ($scope.saving) {
                return;
            }
            var ids = [];
            for (var i = 0; i < devices.length; i++) {
                if (devices[i].selected) {
                    ids.push(devices[i].id);
                }
            }

            var device = {
                'ids': ids,
                'action': $scope.groupAction,
                'groups': $scope.groupsSelection
            };
            $scope.errorMessage = undefined;
            $scope.saving = true;
            deviceService.updateDeviceGroupBulk(device, function () {
                $scope.saving = false;
                $modalInstance.close();
            }, function () {
                $scope.saving = false;
                $scope.errorMessage = localization.localize('error.request.failure');
            });
        };

        $scope.closeModal = function () {
            if (!$scope.saving) {
                $modalInstance.dismiss();
            }
        }
    })
    .controller('DeviceBulkDeleteModalController', function ($scope, $modalInstance, deviceService, localization, devices, count) {
        $scope.deleting = false;
        $scope.errorMessage = undefined;
        $scope.confirmTitle = localization.localize('devices.bulk.delete.title').replace('${count}', count);
        $scope.confirmBody = localization.localize('devices.bulk.delete.body');

        $scope.closeModal = function () {
            if (!$scope.deleting) {
                $modalInstance.dismiss();
            }
        };

        $scope.confirmDelete = function () {
            if ($scope.deleting) {
                return;
            }
            var ids = [];
            for (var i = 0; i < devices.length; i++) {
                if (devices[i].selected) {
                    ids.push(devices[i].id);
                }
            }

            $scope.errorMessage = undefined;
            $scope.deleting = true;
            deviceService.removeDeviceBulk({ ids: ids }, function () {
                $scope.deleting = false;
                $modalInstance.close();
            }, function () {
                $scope.deleting = false;
                $scope.errorMessage = localization.localize('error.request.failure');
            });
        };
    })
    .controller('DeviceModalController',
        function ($scope, $modalInstance, deviceService, configurationService, groupService, device, settings,
            localization, authService, confirmModal) {

            $scope.canEditDevice = authService.hasPermission('edit_devices');

            $scope.migratingDevice = device.hasOwnProperty('oldNumber') && device.oldNumber !== null;
            $scope.migrationHint = $scope.migratingDevice ? localization.localize('form.device.number.locked') : null;

            $scope.groupsList = [];

            groupService.getAllGroups(function (response) {
                $scope.groups = response.data;
                $scope.groupsList = response.data.map(function (group) {
                    return { id: group.id, label: group.name };
                });
            });

            $scope.groupsSelection = (device.groups || []).map(function (group) {
                return { id: group.id };
            });

            $scope.tableFilteringTexts = {
                'buttonDefaultText': localization.localize('table.filtering.no.selected.group'),
                'checkAll': localization.localize('table.filtering.check.all'),
                'uncheckAll': localization.localize('table.filtering.uncheck.all'),
                'dynamicButtonTextSuffix': localization.localize('table.filtering.suffix.group')
            };

            var deviceFields = ["id", "number", "description", "configurationId", "imei", "phone", "groups", "custom1", "custom2", "custom3", "oldNumber"];
            $scope.device = {};
            for (var prop in device) {
                if (device.hasOwnProperty(prop)) {
                    if (deviceFields.indexOf(prop) >= 0) {
                        $scope.device[prop] = device[prop];
                    }
                }
            }

            $scope.settings = settings;

            $scope.loading = false;

            var saveCompletion = function (targetService, pathParams, request) {
                targetService(pathParams, request, function (response) {
                    $scope.loading = false;
                    if (response.status === 'OK') {
                        $modalInstance.close();
                    } else {
                        $scope.errorMessage = localization.localizeServerResponse(response);
                    }
                }, function () {
                    $scope.loading = false;
                    $scope.errorMessage = localization.localizeServerResponse('error.request.failure');
                });
            };

            $scope.save = function () {
                $scope.errorMessage = undefined;

                var user = authService.getUser();

                if (!$scope.device.configurationId) {
                    $scope.errorMessage = localization.localize('error.empty.configuration');
                } else if (!user.allDevicesAvailable && $scope.groupsSelection.length == 0) {
                    $scope.errorMessage = localization.localize('error.empty.group');
                } else if (/[\/?&]/.test($scope.device.number)) {
                    $scope.errorMessage = localization.localize('error.invalid.character');
                } else {
                    $scope.device.groups = $scope.groupsSelection;

                    $scope.loading = true;

                    var targetService;
                    var pathParams = {};
                    var request;

                    if ($scope.canEditDevice) {
                        targetService = deviceService.updateDevice;
                        request = {};
                        for (var prop in $scope.device) {
                            if ($scope.device.hasOwnProperty(prop)) {
                                request[prop] = $scope.device[prop]
                            }
                        }

                        if ($scope.device.number !== device.number &&
                            device.lastUpdate > 0) {
                            // Confirm the migration
                            $scope.loading = false;
                            var localizedText = localization.localize('form.device.migration.warning');
                            confirmModal.getUserConfirmation(localizedText, function () {
                                $scope.loading = true;
                                request.oldNumber = device.number;
                                saveCompletion(targetService, pathParams, request);
                            });
                            return;
                        }
                    } else {
                        targetService = deviceService.updateDeviceDesc;
                        pathParams.id = $scope.device.id;
                        request = $scope.device.description;
                    }

                    saveCompletion(targetService, pathParams, request);
                }
            };

            $scope.closeModal = function () {
                $modalInstance.dismiss();
            };

            configurationService.getAllConfigNames(function (response) {
                $scope.configurations = response.data;
            });

            groupService.getAllGroups(function (response) {
                $scope.groups = response.data;
            });
        })
    .controller('DeviceApplicationSettingsModalController', function ($scope, $modal, $modalInstance,
        localization, deviceService,
        applicationService, alertService,
        device) {

        $scope.device = device;
        $scope.applicationSettings = [];
        $scope.saving = false;

        var applications = [];
        var allApplicationSettings = [];

        $scope.errorMessage = undefined;
        $scope.successMessage = undefined;

        $scope.settingsPaging = {
            currentPage: 1,
            pageSize: 50,
            appSettingsAppFilterText: '',
            appSettingsFilterText: '',
            appSettingsFilterApp: null
        };

        var getAppSettingsApps = function (filter) {
            var lower = filter.toLowerCase();
            var apps = applications.filter(function (app) {
                // Intentionally using app.action == 1 but not app.action === 1
                return app.type === 'app' && (app.name.toLowerCase().indexOf(lower) > -1
                    || app.pkg && app.pkg.toLowerCase().indexOf(lower) > -1
                    || app.version && app.version.toLowerCase().indexOf(lower) > -1);
            });

            apps.sort(function (a, b) {
                let n1 = a.name.toLowerCase();
                let n2 = b.name.toLowerCase();

                if (n1 === n2) {
                    return 0;
                } else if (n1 < n2) {
                    return -1;
                } else {
                    return 1;
                }
            });

            return apps;
        };

        $scope.getAppSettingsApps = getAppSettingsApps;

        $scope.onAppSettingsFilterAppSelected = function ($item) {
            $scope.settingsPaging.appSettingsFilterApp = $item;
            $scope.settingsPaging.appSettingsAppFilterText = $item.pkg;
            filterApplicationSettings();
        };

        $scope.appSettingsAppLookupFormatter = function (val) {
            if (val) {
                return val.pkg;
            } else {
                return null;
            }
        };

        $scope.appSettingsFilterChanged = function () {
            filterApplicationSettings();
        };

        $scope.addApplicationSetting = function () {
            var modalInstance = $modal.open({
                templateUrl: 'app/components/main/view/modal/applicationSetting.html',
                controller: 'ApplicationSettingEditorController',
                resolve: {
                    applicationSetting: function () {
                        return { type: "STRING" };
                    },
                    getApps: function () {
                        return getAppSettingsApps;
                    }
                }
            });

            modalInstance.result.then(function (applicationSetting) {
                if (!applicationSetting.id) {
                    applicationSetting.tempId = new Date().getTime();
                    allApplicationSettings.push(applicationSetting);
                    filterApplicationSettings();
                }
            });
        };

        $scope.editApplicationSetting = function (setting) {
            var modalInstance = $modal.open({
                templateUrl: 'app/components/main/view/modal/applicationSetting.html',
                controller: 'ApplicationSettingEditorController',
                resolve: {
                    applicationSetting: function () {
                        return setting;
                    },
                    getApps: function () {
                        return getAppSettingsApps;
                    }
                }
            });

            modalInstance.result.then(function (applicationSetting) {
                var index = $scope.applicationSettings.findIndex(function (item) {
                    if (item.id) {
                        return item.id === applicationSetting.id;
                    } else if (item.tempId) {
                        return item.tempId === applicationSetting.tempId;
                    } else {
                        return false;
                    }
                });

                if (index >= 0) {
                    allApplicationSettings[index] = applicationSetting;
                    filterApplicationSettings();
                }
            });
        };

        $scope.removeApplicationSetting = function (applicationSetting) {
            var index = $scope.applicationSettings.findIndex(function (item) {
                if (item.id) {
                    return item.id === applicationSetting.id;
                } else if (item.tempId) {
                    return item.tempId === applicationSetting.tempId;
                } else {
                    return false;
                }
            });

            if (index >= 0) {
                allApplicationSettings.splice(index, 1);
                filterApplicationSettings();
            }
        };

        $scope.closeModal = function () {
            $modalInstance.dismiss();
        };

        $scope.save = function () {
            $scope.saving = true;
            $scope.errorMessage = undefined;
            $scope.successMessage = undefined;

            deviceService.saveDeviceApplicationSettings({ id: device.id }, allApplicationSettings, function (response) {
                if (response.status === 'OK') {
                    $modalInstance.close();
                } else {
                    $scope.errorMessage = localization.localize(response.message);
                }
                $scope.saving = false;
            }, function () {
                $scope.saving = false;
                $scope.errorMessage = localization.localize('error.request.failure');
            });
        };

        $scope.notifyDevice = function () {
            $scope.saving = true;
            $scope.errorMessage = undefined;
            $scope.successMessage = undefined;

            deviceService.notifyDeviceOnAppSettingsUpdate({ id: device.id }, {}, function (response) {
                if (response.status === 'OK') {
                    $scope.successMessage = localization.localize('success.config.update.device.app.settings.notification');
                } else {
                    $scope.errorMessage = localization.localize(response.message);
                }
                $scope.saving = false;
            }, function () {
                $scope.saving = false;
                $scope.errorMessage = localization.localize('error.request.failure');
            });
        };

        var filterApplicationSettings = function () {
            $scope.applicationSettings = allApplicationSettings.filter(function (item) {
                var valid = true;
                if ($scope.settingsPaging.appSettingsFilterText && $scope.settingsPaging.appSettingsFilterText.length > 0) {
                    var lower = $scope.settingsPaging.appSettingsFilterText.toLowerCase();

                    valid = (item.name !== null) && (item.name !== undefined) && item.name.toLowerCase().indexOf(lower) > -1
                        || (item.value !== null) && (item.value !== undefined) && item.value.toLowerCase().indexOf(lower) > -1
                        || (item.comment !== null) && ((item.comment !== undefined)) && item.comment.toLowerCase().indexOf(lower) > -1
                }

                if (valid) {
                    if ($scope.settingsPaging.appSettingsFilterApp && $scope.settingsPaging.appSettingsFilterApp.id) {
                        valid = item.applicationId === $scope.settingsPaging.appSettingsFilterApp.id;
                    } else if (typeof $scope.settingsPaging.appSettingsFilterApp === "string") {
                        valid = item.applicationPkg.toLowerCase().indexOf($scope.settingsPaging.appSettingsFilterApp.toLowerCase(0)) > -1;
                    }
                }

                return valid;
            });
        };

        var loadData = function () {
            deviceService.getDeviceApplicationSettings({ id: device.id }, function (response) {
                if (response.status === 'OK') {
                    allApplicationSettings = response.data;
                    filterApplicationSettings();
                } else {
                    $scope.errorMessage = localization.localize(response.message);
                }
            }, alertService.onRequestFailure);

            applicationService.getAllApplications({}, function (response) {
                if (response.status === 'OK') {
                    applications = response.data;
                } else {
                    console.error("Failed to load the list of applications: ", localization.localize(response.message));
                }
            });
        };

        loadData();

    });
