package com.hmdm.persistence.domain;

import io.swagger.annotations.ApiModel;
import io.swagger.annotations.ApiModelProperty;

import java.io.Serializable;

/**
 * <p>Number of devices using one configuration (and how many of them are online), for the
 * Configurations page cards. One row per configuration of DeviceMapper.getDeviceCountsByConfiguration.</p>
 */
@ApiModel(description = "Number of devices using a configuration")
public class ConfigurationDeviceCount implements Serializable {

    private static final long serialVersionUID = 1L;

    @ApiModelProperty("Configuration ID")
    private int configurationId;

    @ApiModelProperty("Devices using the configuration")
    private long total;

    @ApiModelProperty("Of those, devices updated less than 2 hours ago (same as the Devices page 'Online' tile)")
    private long online;

    public int getConfigurationId() {
        return configurationId;
    }

    public void setConfigurationId(int configurationId) {
        this.configurationId = configurationId;
    }

    public long getTotal() {
        return total;
    }

    public void setTotal(long total) {
        this.total = total;
    }

    public long getOnline() {
        return online;
    }

    public void setOnline(long online) {
        this.online = online;
    }
}
