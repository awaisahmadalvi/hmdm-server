/*
 *
 * Headwind MDM: Open Source Android MDM Software
 * https://h-mdm.com
 *
 * Copyright (C) 2019 Headwind Solutions LLC (http://h-sms.com)
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *       http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 *
 */

package com.hmdm.rest.resource;

import java.security.SecureRandom;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

import javax.inject.Inject;
import javax.inject.Named;
import javax.inject.Singleton;
import javax.ws.rs.Consumes;
import javax.ws.rs.DELETE;
import javax.ws.rs.GET;
import javax.ws.rs.POST;
import javax.ws.rs.PUT;
import javax.ws.rs.Path;
import javax.ws.rs.PathParam;
import javax.ws.rs.Produces;
import javax.ws.rs.core.MediaType;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import com.hmdm.notification.PushService;
import com.hmdm.persistence.ApplicationDAO;
import com.hmdm.persistence.ConfigurationDAO;
import com.hmdm.persistence.ConfigurationReferenceExistsException;
import com.hmdm.persistence.CustomerDAO;
import com.hmdm.persistence.DeviceDAO;
import com.hmdm.persistence.UserDAO;
import com.hmdm.persistence.domain.Application;
import com.hmdm.persistence.domain.Configuration;
import com.hmdm.persistence.domain.ConfigurationDeviceCount;
import com.hmdm.persistence.domain.ConfigurationFile;
import com.hmdm.persistence.domain.Customer;
import com.hmdm.persistence.domain.User;
import com.hmdm.rest.json.LookupItem;
import com.hmdm.rest.json.Response;
import com.hmdm.rest.json.UpgradeConfigurationApplicationRequest;
import com.hmdm.security.SecurityContext;
import com.hmdm.util.FileUtil;

import io.swagger.annotations.Api;
import io.swagger.annotations.ApiOperation;
import io.swagger.annotations.ApiParam;
import io.swagger.annotations.Authorization;

@Api(tags = { "Configuration" }, authorizations = { @Authorization("Bearer Token") })
@Singleton
@Path("/private/configurations")
public class ConfigurationResource {

    private static final Logger log = LoggerFactory.getLogger(ConfigurationResource.class);

    private static final String ENVIRONMENT_TESTING = "TESTING";
    private static final String ENVIRONMENT_PRODUCTION = "PRODUCTION";

    private static final int TEMP_PASSWORD_MAX_MINUTES = 30 * 24 * 60;
    private static final SecureRandom TEMP_PASSWORD_RANDOM = new SecureRandom();

    private ConfigurationDAO configurationDAO;
    private ApplicationDAO applicationDAO;
    private PushService pushService;
    private CustomerDAO customerDAO;
    private UserDAO userDAO;
    private DeviceDAO deviceDAO;
    private String baseUrl;

    /**
     * <p>
     * A constructor required by Swagger.
     * </p>
     */
    public ConfigurationResource() {
    }

    @Inject
    public ConfigurationResource(ConfigurationDAO configurationDAO,
            ApplicationDAO applicationDAO,
            PushService pushService,
            CustomerDAO customerDAO,
            UserDAO userDAO,
            DeviceDAO deviceDAO,
            @Named("base.url") String baseUrl) {
        this.configurationDAO = configurationDAO;
        this.applicationDAO = applicationDAO;
        this.pushService = pushService;
        this.customerDAO = customerDAO;
        this.userDAO = userDAO;
        this.deviceDAO = deviceDAO;
        this.baseUrl = baseUrl;
    }

    // =================================================================================================================
    @ApiOperation(value = "Get configurations", notes = "Gets the list of available configurations", response = Configuration.class, responseContainer = "List")
    @GET
    @Path("/search")
    @Produces(MediaType.APPLICATION_JSON)
    public Response getAllConfigurations() {
        if (!SecurityContext.get().hasPermission("configurations")) {
            log.error("Unauthorized attempt to access configurations");
            return Response.PERMISSION_DENIED();
        }
        List<Configuration> configurations = this.configurationDAO.getAllConfigurations();
        configurations.forEach(c -> c.setBaseUrl(this.configurationDAO.getBaseUrl()));
        return Response.OK(configurations);
    }

    // =================================================================================================================
    @ApiOperation(value = "Get configuration names", notes = "Gets the list of available configuration names", response = LookupItem.class, responseContainer = "List")
    @GET
    @Path("/list")
    @Produces(MediaType.APPLICATION_JSON)
    public Response getAllConfigurationNames() {
        // This list is available to users with all permissions
        List<LookupItem> items = this.configurationDAO.getAllConfigurations()
                .stream()
                .map(configuration -> new LookupItem(configuration.getId(), configuration.getName()))
                .collect(Collectors.toList());
        return Response.OK(items);
    }

    // =================================================================================================================
    @ApiOperation(value = "Get device counts per configuration", notes = "Number of devices using each configuration, " +
            "and how many of them are online (updated less than 2 hours ago), as a map of configuration ID to " +
            "{total, online}. Only devices the current user may see; configurations without devices are left out. " +
            "One aggregate query.")
    @GET
    @Path("/device-counts")
    @Produces(MediaType.APPLICATION_JSON)
    public Response getDeviceCountsByConfiguration() {
        if (!SecurityContext.get().hasPermission("configurations")) {
            log.error("Unauthorized attempt to get device counts per configuration");
            return Response.PERMISSION_DENIED();
        }
        try {
            Map<Integer, Map<String, Long>> counts = new HashMap<>();
            for (ConfigurationDeviceCount row : this.deviceDAO.getDeviceCountsByConfiguration()) {
                Map<String, Long> value = new HashMap<>();
                value.put("total", row.getTotal());
                value.put("online", row.getOnline());
                counts.put(row.getConfigurationId(), value);
            }
            return Response.OK(counts);
        } catch (Exception e) {
            log.error("Unexpected error when counting devices per configuration", e);
            return Response.INTERNAL_ERROR();
        }
    }

    // =================================================================================================================
    @ApiOperation(value = "Get configuration environments", notes = "Gets the display-only environment marker " +
            "(TESTING / PRODUCTION) of every available configuration that has one, as a map of configuration ID to value")
    @GET
    @Path("/environments")
    @Produces(MediaType.APPLICATION_JSON)
    public Response getConfigurationEnvironments() {
        // Same audience as /list (configuration names): the Devices page uses it next to that list
        Map<Integer, String> environments = new HashMap<>();
        this.configurationDAO.getAllConfigurations().forEach(c -> {
            if (c.getEnvironment() != null) {
                environments.put(c.getId(), c.getEnvironment());
            }
        });
        return Response.OK(environments);
    }

    // =================================================================================================================
    @ApiOperation(value = "Set configuration environment", notes = "Sets the display-only environment marker of a " +
            "configuration: {\"environment\": \"TESTING\" | \"PRODUCTION\" | null}. Changes nothing else and doesn't " +
            "notify devices; the value is never sent to devices.")
    @PUT
    @Path("/{id}/environment")
    @Consumes(MediaType.APPLICATION_JSON)
    @Produces(MediaType.APPLICATION_JSON)
    public Response updateConfigurationEnvironment(@PathParam("id") Integer id, Map<String, String> request) {
        if (!SecurityContext.get().hasPermission("configurations") ||
                !configurationDAO.hasConfigurationAccess(id)) {
            log.error("Unauthorized attempt to set the environment of the configuration " + id +
                    " by user " + SecurityContext.get().getCurrentUserName());
            return Response.PERMISSION_DENIED();
        }
        String environment = request != null ? request.get("environment") : null;
        if (environment != null && environment.isEmpty()) {
            environment = null;
        }
        if (environment != null && !ENVIRONMENT_TESTING.equals(environment) && !ENVIRONMENT_PRODUCTION.equals(environment)) {
            return Response.ERROR("error.configuration.environment.invalid");
        }
        try {
            this.configurationDAO.updateConfigurationEnvironment(id, environment);
            log.info("Configuration " + id + " environment set to " + environment + " by user "
                    + SecurityContext.get().getCurrentUserName());
            return Response.OK();
        } catch (Exception e) {
            log.error("Unexpected error when setting the environment of the configuration " + id, e);
            return Response.INTERNAL_ERROR();
        }
    }

    // =================================================================================================================
    @ApiOperation(value = "Set configuration main app", notes = "Sets the reporting-only main app of a configuration: " +
            "{\"applicationId\": <ID of an application in the configuration> | null}. Changes nothing else and doesn't " +
            "notify devices; the value is never sent to devices.")
    @PUT
    @Path("/{id}/main-active-app")
    @Consumes(MediaType.APPLICATION_JSON)
    @Produces(MediaType.APPLICATION_JSON)
    public Response updateConfigurationMainActiveApp(@PathParam("id") Integer id, Map<String, Integer> request) {
        if (!SecurityContext.get().hasPermission("configurations") ||
                !configurationDAO.hasConfigurationAccess(id)) {
            log.error("Unauthorized attempt to set the main app of the configuration " + id +
                    " by user " + SecurityContext.get().getCurrentUserName());
            return Response.PERMISSION_DENIED();
        }
        Integer applicationId = request != null ? request.get("applicationId") : null;
        try {
            if (applicationId != null) {
                // Only an application that is part of this configuration
                boolean inConfiguration = this.configurationDAO.getConfigurationApplications(id).stream()
                        .anyMatch(app -> app.isSelected() && applicationId.equals(app.getId()));
                if (!inConfiguration) {
                    return Response.ERROR("error.configuration.main.app.invalid");
                }
            }
            this.configurationDAO.updateConfigurationMainActiveApp(id, applicationId);
            log.info("Configuration " + id + " main app set to " + applicationId + " by user "
                    + SecurityContext.get().getCurrentUserName());
            return Response.OK();
        } catch (Exception e) {
            log.error("Unexpected error when setting the main app of the configuration " + id, e);
            return Response.INTERNAL_ERROR();
        }
    }

    // =================================================================================================================
    @ApiOperation(value = "Set temporary settings PIN", notes = "Sets a time-limited administrator PIN of a " +
            "configuration: {\"password\": <PIN, or empty to generate 6 random digits>, \"durationMinutes\": <1.." +
            TEMP_PASSWORD_MAX_MINUTES + ">}. Replaces any previous temporary PIN; the permanent password keeps " +
            "working. Devices are notified. Returns {password, expires}.")
    @PUT
    @Path("/{id}/temp-password")
    @Consumes(MediaType.APPLICATION_JSON)
    @Produces(MediaType.APPLICATION_JSON)
    public Response setConfigurationTempPassword(@PathParam("id") Integer id, Map<String, Object> request) {
        if (!SecurityContext.get().hasPermission("configurations") ||
                !configurationDAO.hasConfigurationAccess(id)) {
            log.error("Unauthorized attempt to set the temporary PIN of the configuration " + id +
                    " by user " + SecurityContext.get().getCurrentUserName());
            return Response.PERMISSION_DENIED();
        }
        Object passwordValue = request != null ? request.get("password") : null;
        String password = passwordValue != null ? passwordValue.toString().trim() : "";
        Object durationValue = request != null ? request.get("durationMinutes") : null;
        int durationMinutes;
        try {
            durationMinutes = durationValue != null ? Integer.parseInt(durationValue.toString()) : 0;
        } catch (NumberFormatException e) {
            durationMinutes = 0;
        }
        if (durationMinutes < 1 || durationMinutes > TEMP_PASSWORD_MAX_MINUTES) {
            return Response.ERROR("error.configuration.temp.pin.duration");
        }
        if (password.isEmpty()) {
            password = String.format("%06d", TEMP_PASSWORD_RANDOM.nextInt(1000000));
        } else if (password.length() > 100) {
            return Response.ERROR("error.configuration.temp.pin.invalid");
        }
        long expires = System.currentTimeMillis() + durationMinutes * 60000L;
        try {
            this.configurationDAO.updateConfigurationTempPassword(id, password, expires);
            this.pushService.notifyDevicesOnUpdate(id);
            log.info("Configuration " + id + " temporary PIN set for " + durationMinutes + " min by user "
                    + SecurityContext.get().getCurrentUserName());
            Map<String, Object> result = new HashMap<>();
            result.put("password", password);
            result.put("expires", expires);
            return Response.OK(result);
        } catch (Exception e) {
            log.error("Unexpected error when setting the temporary PIN of the configuration " + id, e);
            return Response.INTERNAL_ERROR();
        }
    }

    // =================================================================================================================
    @ApiOperation(value = "Revoke temporary settings PIN", notes = "Removes the time-limited administrator PIN of a " +
            "configuration before it expires. Devices are notified.")
    @DELETE
    @Path("/{id}/temp-password")
    @Produces(MediaType.APPLICATION_JSON)
    public Response revokeConfigurationTempPassword(@PathParam("id") Integer id) {
        if (!SecurityContext.get().hasPermission("configurations") ||
                !configurationDAO.hasConfigurationAccess(id)) {
            log.error("Unauthorized attempt to revoke the temporary PIN of the configuration " + id +
                    " by user " + SecurityContext.get().getCurrentUserName());
            return Response.PERMISSION_DENIED();
        }
        try {
            this.configurationDAO.updateConfigurationTempPassword(id, null, null);
            this.pushService.notifyDevicesOnUpdate(id);
            log.info("Configuration " + id + " temporary PIN revoked by user "
                    + SecurityContext.get().getCurrentUserName());
            return Response.OK();
        } catch (Exception e) {
            log.error("Unexpected error when revoking the temporary PIN of the configuration " + id, e);
            return Response.INTERNAL_ERROR();
        }
    }

    // =================================================================================================================
    @ApiOperation(value = "Search configurations", notes = "Searches configurations meeting the specified filter value", response = Configuration.class, responseContainer = "List")
    @GET
    @Path("/search/{value}")
    @Produces(MediaType.APPLICATION_JSON)
    public Response searchConfigurations(@PathParam("value") String value) {
        if (!SecurityContext.get().hasPermission("configurations")) {
            log.error("Unauthorized attempt to access configurations");
            return Response.PERMISSION_DENIED();
        }
        List<Configuration> configurations = this.configurationDAO.getAllConfigurationsByValue(value);
        configurations.forEach(c -> c.setBaseUrl(this.configurationDAO.getBaseUrl()));
        return Response.OK(configurations);
    }

    // =================================================================================================================
    /**
     * <p>
     * Gets the list of configuration id/names matching the specified filter for
     * autocompletions.
     * </p>
     *
     * @param filter a filter to be used for filtering the records.
     * @return a response with list of configurations matching the specified filter.
     */
    @ApiOperation(value = "Get configurations for autocompletions")
    @POST
    @Path("/autocomplete")
    @Produces(MediaType.APPLICATION_JSON)
    public Response getConfigurations(String filter) {
        try {
            List<LookupItem> groups = this.configurationDAO.getAllConfigurationsByValue(filter)
                    .stream()
                    .map(configuration -> new LookupItem(configuration.getId(), configuration.getName()))
                    .collect(Collectors.toList());
            return Response.OK(groups);
        } catch (Exception e) {
            log.error("Failed to search the configurations due to unexpected error. Filter: {}", filter, e);
            return Response.INTERNAL_ERROR();
        }
    }

    // =================================================================================================================
    @ApiOperation(value = "Create or update configuration", notes = "Creates a new configuration (if id is not provided) or update existing one otherwise.")
    @PUT
    @Consumes(MediaType.APPLICATION_JSON)
    @Produces(MediaType.APPLICATION_JSON)
    public Response updateConfiguration(Configuration configuration) {
        if (!SecurityContext.get().hasPermission("configurations")) {
            log.error("Unauthorized attempt to update the configuration " + configuration.getId() +
                    ", user " + SecurityContext.get().getCurrentUserName());
            return Response.PERMISSION_DENIED();
        }
        try {
            Configuration dbConfiguration = this.configurationDAO.getConfigurationByName(configuration.getName());
            final Integer id = configuration.getId();
            if (dbConfiguration != null && !dbConfiguration.getId().equals(id)) {
                return Response.DUPLICATE_ENTITY("error.duplicate.configuration");
            } else {
                if (id == null) {
                    if (!SecurityContext.get().hasPermission("add_config")) {
                        log.error("Unauthorized attempt to create the configuration " + configuration.getId() +
                                "by user " + SecurityContext.get().getCurrentUserName());
                        return Response.PERMISSION_DENIED();
                    }
                    configuration.setDisableLocation(false); // Not used but shouldn't be NULL
                    this.configurationDAO.insertConfiguration(configuration);
                    User user = SecurityContext.get().getCurrentUser().get();
                    if (!user.isAllConfigAvailable()) {
                        // User should get permissions to edit a configuration he created
                        user.getConfigurations().add(new LookupItem(configuration.getId(), null));
                        userDAO.updateUserMainDetails(user);
                    }
                } else {
                    if (!configurationDAO.hasConfigurationAccess(id)) {
                        log.error("Unauthorized attempt to update the configuration " + configuration.getId() +
                                "by user " + SecurityContext.get().getCurrentUserName());
                        return Response.PERMISSION_DENIED();
                    }
                    log.info("Configuration " + configuration.getName() + " updated by user "
                            + SecurityContext.get().getCurrentUserName());
                    this.configurationDAO.updateConfiguration(configuration);
                    this.pushService.notifyDevicesOnUpdate(configuration.getId());
                }
                configuration = getConfiguration(configuration.getId());

                return Response.OK(configuration);
            }
        } catch (Exception e) {
            log.error("Unexpected error when saving the configuration", e);
            e.printStackTrace();
            return Response.INTERNAL_ERROR();
        }
    }

    // =================================================================================================================
    @ApiOperation(value = "Upgrade configuration application", notes = "Upgrades the application used by configuration to most recent version", response = Configuration.class)
    @PUT
    @Consumes(MediaType.APPLICATION_JSON)
    @Produces(MediaType.APPLICATION_JSON)
    @Path("/application/upgrade")
    public Response upgradeConfiguration(UpgradeConfigurationApplicationRequest request) {
        if (!SecurityContext.get().hasPermission("configurations") ||
                !configurationDAO.hasConfigurationAccess(request.getConfigurationId())) {
            log.error("Unauthorized attempt to upgrade the configuration " + request.getConfigurationId());
            return Response.PERMISSION_DENIED();
        }
        try {
            this.configurationDAO.upgradeConfigurationApplication(request.getConfigurationId(),
                    request.getApplicationId());
            final Configuration configuration = this.getConfiguration(request.getConfigurationId());
            return Response.OK(configuration);
        } catch (Exception e) {
            log.error(
                    "Failed to upgrade application #{} for configuration #{} to latest version due to unexpected error",
                    request.getConfigurationId(), request.getApplicationId(), e);
            return Response.INTERNAL_ERROR();
        }
    }

    // =================================================================================================================
    @ApiOperation(value = "Copy configuration", notes = "Creates a new copy of configuration referenced by the id and names it with provided name.")
    @PUT
    @Consumes(MediaType.APPLICATION_JSON)
    @Produces(MediaType.APPLICATION_JSON)
    @Path("/copy")
    public Response copyConfiguration(Configuration configuration) {
        if (!SecurityContext.get().hasPermission("copy_config") ||
                !configurationDAO.hasConfigurationAccess(configuration.getId())) {
            log.error("Unauthorized attempt to copy the configuration " + configuration.getId());
            return Response.PERMISSION_DENIED();
        }
        Configuration dbConfiguration = this.configurationDAO.getConfigurationByName(configuration.getName());
        if (dbConfiguration != null) {
            return Response.DUPLICATE_ENTITY("error.duplicate.configuration");
        } else {
            dbConfiguration = this.getConfiguration(configuration.getId());
            List<Application> configurationApplications = this.configurationDAO
                    .getPlainConfigurationApplications(configuration.getId());
            Configuration copy = dbConfiguration.newCopy();
            copy.setName(configuration.getName());
            copy.setDescription(configuration.getDescription());
            copy.setApplications(configurationApplications);
            copy.setBaseUrl(this.configurationDAO.getBaseUrl());
            this.configurationDAO.insertConfiguration(copy);
            User user = SecurityContext.get().getCurrentUser().get();
            if (!user.isAllConfigAvailable()) {
                // User should get permissions to edit a configuration he created
                user.getConfigurations().add(new LookupItem(copy.getId(), null));
                userDAO.updateUserMainDetails(user);
            }
            return Response.OK();
        }
    }

    // =================================================================================================================
    @ApiOperation(value = "Delete configuration", notes = "Deletes a configuration referenced by the specified ID.")
    @DELETE
    @Path("/{id}")
    @Produces(MediaType.APPLICATION_JSON)
    public Response removeConfiguration(@PathParam("id") @ApiParam("Configuration ID") Integer id) {
        if (!SecurityContext.get().hasPermission("copy_config") ||
                !configurationDAO.hasConfigurationAccess(id)) {
            log.error("Unauthorized attempt to delete the configuration " + id);
            return Response.PERMISSION_DENIED();
        }
        try {
            this.configurationDAO.removeConfigurationById(id);
            return Response.OK();
        } catch (ConfigurationReferenceExistsException e) {
            log.error("Failed to delete configuration #{}", id, e);
            return Response.CONFIGURATION_DEVICE_REFERENCE_EXISTS();
        } catch (Exception e) {
            log.error("Failed to delete configuration #{}", id, e);
            return Response.INTERNAL_ERROR();
        }
    }

    @ApiOperation(value = "", hidden = true)
    @GET
    @Path("/applications")
    @Produces(MediaType.APPLICATION_JSON)
    public Response getAllApplications() {
        return Response.OK(this.applicationDAO.getAllApplications());
    }

    // =================================================================================================================
    @ApiOperation(value = "Get configuration applications", notes = "Gets the list of all applications in context of usage by the requested configuration", response = Application.class, responseContainer = "List")
    @GET
    @Path("/applications/{id}")
    @Produces(MediaType.APPLICATION_JSON)
    public Response getConfigurationApplications(@PathParam("id") @ApiParam("Configuration ID") Integer id) {
        if (!SecurityContext.get().hasPermission("configurations") ||
                !configurationDAO.hasConfigurationAccess(id)) {
            log.error("Unauthorized attempt to access configuration applications");
            return Response.PERMISSION_DENIED();
        }
        return Response.OK(this.configurationDAO.getConfigurationApplications(id));
    }

    // =================================================================================================================
    @ApiOperation(value = "Get configuration", notes = "Gets the details for configuration referenced by the specified ID", response = Configuration.class)
    @GET
    @Path("/{id}")
    @Produces(MediaType.APPLICATION_JSON)
    public Response getConfigurationById(@PathParam("id") Integer id) {
        if (!SecurityContext.get().hasPermission("configurations") ||
                !configurationDAO.hasConfigurationAccess(id)) {
            log.error("Unauthorized attempt to access the configuration " + id);
            return Response.PERMISSION_DENIED();
        }

        Configuration configurationById = getConfiguration(id);

        return Response.OK(configurationById);
    }

    /**
     * <p>
     * Gets the configuration referenced by the specified ID from DB.
     * </p>
     *
     * @param id an ID of a configuration to get data for.
     *
     * @return a configuration referenced by the specified ID or <code>null</code>
     *         if there is no such configuration.
     */
    private Configuration getConfiguration(Integer id) {

        Configuration configuration = this.configurationDAO.getConfigurationByIdFull(id);
        if (configuration != null) {
            configuration.setBaseUrl(this.configurationDAO.getBaseUrl());
            final List<ConfigurationFile> files = configuration.getFiles();
            if (files != null && !files.isEmpty()) {
                final Customer customer = this.customerDAO.findById(configuration.getCustomerId());

                files.forEach(file -> {
                    if (file.getExternalUrl() != null) {
                        file.setUrl(file.getExternalUrl());
                    } else if (file.getFilePath() != null) {
                        final String url = FileUtil.createFileUrl(this.baseUrl, customer.getFilesDir(),
                                file.getFilePath());
                        file.setUrl(url);
                    }
                });
            }

        }
        return configuration;
    }
}
