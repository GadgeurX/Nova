/**
 * Nova builds only: Live Activity for the pet companion on iOS.
 *
 * Adds the widget extension target (NovaCompanionWidget) that renders the Live Activity, an App
 * Group shared with the app (the app writes the pet frames there), and NSSupportsLiveActivities.
 * Sources live in modules/nova-companion (widget/ and the shared ios/NovaCompanionAttributes.swift).
 * The same extension carries Nova's lock screen widget and control (nova/apple, see withNovaAppleWatch.js).
 */
const { withEntitlementsPlist, withInfoPlist, withXcodeProject } = require('@expo/config-plugins');
const { copyFileSync, mkdirSync, writeFileSync } = require('node:fs');
const { basename, join } = require('node:path');
const { NOVA_APPLE_WIDGET_SOURCES } = require('./withNovaAppleWatch.js');

const TARGET = 'NovaCompanionWidget';
const MODULE_DIR = join(__dirname, '..', 'modules', 'nova-companion');
const SOURCES = [
    { from: join(MODULE_DIR, 'widget', 'NovaCompanionWidget.swift'), name: 'NovaCompanionWidget.swift' },
    { from: join(MODULE_DIR, 'ios', 'NovaCompanionAttributes.swift'), name: 'NovaCompanionAttributes.swift' },
    ...NOVA_APPLE_WIDGET_SOURCES.map((from) => ({ from, name: basename(from) })),
];

function appGroupFor(bundleId) {
    return `group.${bundleId}`;
}

function entitlementsXml(group) {
    return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>com.apple.security.application-groups</key>
	<array>
		<string>${group}</string>
	</array>
</dict>
</plist>
`;
}

function copyWidgetSources(iosRoot, group) {
    const dir = join(iosRoot, TARGET);
    mkdirSync(dir, { recursive: true });
    for (const source of SOURCES) copyFileSync(source.from, join(dir, source.name));
    copyFileSync(join(MODULE_DIR, 'widget', 'Info.plist'), join(dir, 'Info.plist'));
    writeFileSync(join(dir, `${TARGET}.entitlements`), entitlementsXml(group));
}

function readAppBuildSetting(project, key) {
    const configs = project.pbxXCBuildConfigurationSection();
    for (const id of Object.keys(configs)) {
        const settings = configs[id] && configs[id].buildSettings;
        if (settings && settings.PRODUCT_BUNDLE_IDENTIFIER && settings[key] !== undefined && !String(settings.PRODUCT_NAME || '').includes(TARGET)) {
            return settings[key];
        }
    }
    return undefined;
}

function addWidgetTarget(project, bundleId, group) {
    if (project.pbxTargetByName(TARGET)) return;

    const marketingVersion = readAppBuildSetting(project, 'MARKETING_VERSION') ?? '1.0';
    const projectVersion = readAppBuildSetting(project, 'CURRENT_PROJECT_VERSION') ?? '1';

    const fileNames = [...SOURCES.map((source) => source.name), 'Info.plist', `${TARGET}.entitlements`];
    const widgetGroup = project.addPbxGroup(fileNames, TARGET, TARGET);
    const mainGroupId = project.getFirstProject().firstProject.mainGroup;
    project.addToPbxGroup(widgetGroup.uuid, mainGroupId);

    const target = project.addTarget(TARGET, 'app_extension', TARGET, `${bundleId}.${TARGET}`);
    project.addBuildPhase(SOURCES.map((source) => source.name), 'PBXSourcesBuildPhase', 'Sources', target.uuid);
    project.addBuildPhase([], 'PBXResourcesBuildPhase', 'Resources', target.uuid);
    project.addBuildPhase([], 'PBXFrameworksBuildPhase', 'Frameworks', target.uuid);

    const configurationList = project.pbxXCConfigurationList()[target.pbxNativeTarget.buildConfigurationList];
    const configs = project.pbxXCBuildConfigurationSection();
    for (const ref of configurationList.buildConfigurations) {
        const settings = configs[ref.value].buildSettings;
        Object.assign(settings, {
            PRODUCT_NAME: `"${TARGET}"`,
            PRODUCT_BUNDLE_IDENTIFIER: `"${bundleId}.${TARGET}"`,
            INFOPLIST_FILE: `"${TARGET}/Info.plist"`,
            CODE_SIGN_ENTITLEMENTS: `"${TARGET}/${TARGET}.entitlements"`,
            GENERATE_INFOPLIST_FILE: 'NO',
            IPHONEOS_DEPLOYMENT_TARGET: '16.2',
            SWIFT_VERSION: '5.0',
            TARGETED_DEVICE_FAMILY: '"1,2"',
            SKIP_INSTALL: 'YES',
            CLANG_ENABLE_MODULES: 'YES',
            MARKETING_VERSION: marketingVersion,
            CURRENT_PROJECT_VERSION: projectVersion,
            NOVA_COMPANION_APP_GROUP: `"${group}"`,
            LD_RUNPATH_SEARCH_PATHS: '"$(inherited) @executable_path/Frameworks @executable_path/../../Frameworks"',
        });
    }
}

module.exports = function withNovaCompanionLiveActivity(config) {
    const bundleId = config.ios && config.ios.bundleIdentifier;
    if (!bundleId) return config;
    const group = appGroupFor(bundleId);

    config = withInfoPlist(config, (mod) => {
        mod.modResults.NSSupportsLiveActivities = true;
        mod.modResults.NovaCompanionAppGroup = group;
        return mod;
    });

    config = withEntitlementsPlist(config, (mod) => {
        const groups = new Set(mod.modResults['com.apple.security.application-groups'] || []);
        groups.add(group);
        mod.modResults['com.apple.security.application-groups'] = [...groups];
        return mod;
    });

    config = withXcodeProject(config, (mod) => {
        copyWidgetSources(mod.modRequest.platformProjectRoot, group);
        addWidgetTarget(mod.modResults, bundleId, group);
        return mod;
    });

    return config;
};
