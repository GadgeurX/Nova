/**
 * Nova builds only: Apple Watch app, its complication, and the Siri / Shortcuts intents of the iPhone.
 *
 * - iPhone app (Nova target): the shared Swift client + App Intents ("Demander à Nova", "Nouvelle
 *   session Nova", "Jumeler l'Apple Watch avec Nova") and the PC address (NovaAiguillageURL).
 * - NovaMontre: single-target watchOS app (SwiftUI), embedded in the iPhone app ("Embed Watch Content"),
 *   so installing Nova on the iPhone offers it on the paired watch.
 * - NovaMontreWidget: the watch widget extension (complication, Smart Stack, watchOS 26 control),
 *   embedded in the watch app.
 *
 * Sources live in nova/apple (tested on the Mac with `swift test`); docs/apple-watch.md has the design.
 * The iPhone lock screen widget and control live in the NovaCompanionWidget extension
 * (withNovaCompanionLiveActivity.js compiles NOVA_APPLE_WIDGET_SOURCES).
 */
const { withInfoPlist, withXcodeProject } = require('@expo/config-plugins');
const { copyFileSync, mkdirSync, readdirSync, writeFileSync } = require('node:fs');
const { join, basename } = require('node:path');

const APPLE_DIR = join(__dirname, '..', 'nova', 'apple');
const ICON = join(__dirname, '..', 'nova', 'icone', 'nova-icon-1024.png');
const GROUP_DIR = 'NovaApple';
const WATCH = 'NovaMontre';
const WATCH_WIDGET = 'NovaMontreWidget';
const WATCHOS_DEPLOYMENT_TARGET = '10.0';

function swiftFiles(subdir) {
    const dir = join(APPLE_DIR, subdir);
    return readdirSync(dir).filter((name) => name.endsWith('.swift')).sort().map((name) => join(dir, name));
}

const SHARED = [...swiftFiles('Sources/NovaDistant'), ...swiftFiles('Intents')];
const PHONE_SOURCES = [...SHARED, ...swiftFiles('PhoneIntents')];
const WATCH_SOURCES = [...SHARED, ...swiftFiles('WatchApp')];
const WATCH_WIDGET_SOURCES = [...SHARED, ...swiftFiles('Widgets'), ...swiftFiles('WatchWidget')];
/** Compiled into the iPhone NovaCompanionWidget extension (lock screen widget + control). */
const NOVA_APPLE_WIDGET_SOURCES = [...SHARED, ...swiftFiles('Widgets')];

function appGroupFor(bundleId) {
    return `group.${bundleId}`;
}

/** `https://<pc>/aiguillage/v1/`, from the default relay of the build (same host as Nova's services). */
function aiguillageUrl() {
    const raw = (process.env.EXPO_PUBLIC_HAPPY_SERVER_URL || '').trim() || 'https://nova.tail9bf1b2.ts.net';
    try {
        const url = new URL(raw);
        return url.protocol === 'https:' ? `${url.origin}/aiguillage/v1/` : null;
    } catch {
        return null;
    }
}

function plist(entries) {
    const body = Object.entries(entries).map(([key, value]) => {
        if (value === true || value === false) return `\t<key>${key}</key>\n\t<${value}/>`;
        if (typeof value === 'object') {
            const inner = Object.entries(value).map(([k, v]) => `\t\t<key>${k}</key>\n\t\t<string>${v}</string>`).join('\n');
            return `\t<key>${key}</key>\n\t<dict>\n${inner}\n\t</dict>`;
        }
        return `\t<key>${key}</key>\n\t<string>${value}</string>`;
    }).join('\n');
    return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
${body}
</dict>
</plist>
`;
}

function entitlements(group) {
    return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
\t<key>com.apple.security.application-groups</key>
\t<array>
\t\t<string>${group}</string>
\t</array>
</dict>
</plist>
`;
}

const BUNDLE_BASE = {
    CFBundleDevelopmentRegion: 'fr',
    CFBundleDisplayName: 'Nova',
    CFBundleExecutable: '$(EXECUTABLE_NAME)',
    CFBundleIdentifier: '$(PRODUCT_BUNDLE_IDENTIFIER)',
    CFBundleInfoDictionaryVersion: '6.0',
    CFBundleName: '$(PRODUCT_NAME)',
    CFBundlePackageType: '$(PRODUCT_BUNDLE_PACKAGE_TYPE)',
    CFBundleShortVersionString: '$(MARKETING_VERSION)',
    CFBundleVersion: '$(CURRENT_PROJECT_VERSION)',
};

/** Copies the sources and writes the plists, entitlements and the watch icon under ios/NovaApple. */
function writeFiles(iosRoot, bundleId, group) {
    const dir = join(iosRoot, GROUP_DIR);
    mkdirSync(dir, { recursive: true });
    for (const file of new Set([...PHONE_SOURCES, ...WATCH_SOURCES, ...WATCH_WIDGET_SOURCES])) {
        copyFileSync(file, join(dir, basename(file)));
    }
    writeFileSync(join(dir, `${WATCH}-Info.plist`), plist({
        ...BUNDLE_BASE,
        WKApplication: true,
        WKCompanionAppBundleIdentifier: bundleId,
        // The watch reaches the PC by itself (its own network and token), iPhone nearby or not.
        WKRunsIndependentlyOfCompanionApp: true,
        NSMicrophoneUsageDescription: 'Nova enregistre votre voix pour la dictée : le PC la transcrit avec Whisper.',
        NovaAppGroup: group,
    }));
    writeFileSync(join(dir, `${WATCH_WIDGET}-Info.plist`), plist({
        ...BUNDLE_BASE,
        NovaAppGroup: group,
        NSExtension: { NSExtensionPointIdentifier: 'com.apple.widgetkit-extension' },
    }));
    writeFileSync(join(dir, `${WATCH}.entitlements`), entitlements(group));
    writeFileSync(join(dir, `${WATCH_WIDGET}.entitlements`), entitlements(group));

    const icon = join(dir, `${WATCH}Assets.xcassets`, 'AppIcon.appiconset');
    mkdirSync(icon, { recursive: true });
    copyFileSync(ICON, join(icon, 'icon-1024.png'));
    writeFileSync(join(icon, 'Contents.json'), JSON.stringify({
        images: [{ filename: 'icon-1024.png', idiom: 'universal', platform: 'watchos', size: '1024x1024' }],
        info: { author: 'xcode', version: 1 },
    }, null, 2));
    writeFileSync(join(dir, `${WATCH}Assets.xcassets`, 'Contents.json'), JSON.stringify({ info: { author: 'xcode', version: 1 } }, null, 2));
}

// --- pbxproj editing (objects written directly: the `xcode` helpers only know iOS-style embedding) ---

function q(value) {
    return `"${value}"`;
}

class Pbx {
    constructor(project) {
        this.project = project;
        this.objects = project.hash.project.objects;
    }

    add(isa, object, comment) {
        const uuid = this.project.generateUuid();
        if (!this.objects[isa]) this.objects[isa] = {};
        this.objects[isa][uuid] = { isa, ...object };
        if (comment) this.objects[isa][`${uuid}_comment`] = comment;
        return uuid;
    }

    nativeTargetUuid(name) {
        const targets = this.objects.PBXNativeTarget || {};
        return Object.keys(targets).find((key) => !key.endsWith('_comment') && String(targets[key].name).replace(/"/g, '') === name);
    }

    phaseOf(targetUuid, isa) {
        const target = this.objects.PBXNativeTarget[targetUuid];
        const entry = target.buildPhases.find((phase) => this.objects[isa] && this.objects[isa][phase.value]);
        return entry && this.objects[isa][entry.value];
    }

    /**
     * One file reference per file of the NovaApple group (shared by every target that compiles it).
     * The path keeps the folder (`NovaApple/x.swift`, group without path): the `xcode` helpers used by
     * other plugins match references by path, and must not adopt these for their own same-named copies.
     */
    fileRef(name, lastKnownFileType) {
        if (!this.refs) this.refs = new Map();
        if (this.refs.has(name)) return this.refs.get(name);
        const uuid = this.add('PBXFileReference', { lastKnownFileType, name: q(name), path: q(`${GROUP_DIR}/${name}`), sourceTree: q('<group>') }, name);
        this.refs.set(name, uuid);
        this.groupChildren.push({ value: uuid, comment: name });
        return uuid;
    }

    buildFile(fileRef, name, phaseName, settings) {
        const uuid = this.add('PBXBuildFile', { fileRef, fileRef_comment: name, ...(settings ? { settings } : {}) }, `${name} in ${phaseName}`);
        return { value: uuid, comment: `${name} in ${phaseName}` };
    }

    phase(isa, name, files, extra = {}) {
        const uuid = this.add(isa, { buildActionMask: 2147483647, files, runOnlyForDeploymentPostprocessing: 0, ...extra }, name);
        return { value: uuid, comment: name };
    }

    product(name, explicitFileType) {
        const uuid = this.add('PBXFileReference', { explicitFileType, includeInIndex: 0, path: q(name), sourceTree: 'BUILT_PRODUCTS_DIR' }, name);
        const mainGroup = this.objects.PBXGroup[this.project.getFirstProject().firstProject.mainGroup];
        const productsEntry = mainGroup.children.find((child) => child.comment === 'Products');
        if (productsEntry) this.objects.PBXGroup[productsEntry.value].children.push({ value: uuid, comment: name });
        return uuid;
    }

    configurationList(name, settings) {
        const configs = ['Debug', 'Release'].map((configName) => ({
            value: this.add('XCBuildConfiguration', { buildSettings: { ...settings }, name: configName }, configName),
            comment: configName,
        }));
        const comment = `Build configuration list for PBXNativeTarget "${name}"`;
        return this.add('XCConfigurationList', { buildConfigurations: configs, defaultConfigurationIsVisible: 0, defaultConfigurationName: 'Release' }, comment);
    }

    target({ name, productType, productRef, productName, buildConfigurationList, buildPhases }) {
        const uuid = this.add('PBXNativeTarget', {
            buildConfigurationList,
            buildConfigurationList_comment: `Build configuration list for PBXNativeTarget "${name}"`,
            buildPhases,
            buildRules: [],
            dependencies: [],
            name: q(name),
            productName: q(name),
            productReference: productRef,
            productReference_comment: productName,
            productType: q(productType),
        }, name);
        const project = this.project.getFirstProject().firstProject;
        project.targets.push({ value: uuid, comment: name });
        return uuid;
    }

    dependOn(parentUuid, childUuid, childName) {
        const projectUuid = this.project.getFirstProject().uuid;
        const proxy = this.add('PBXContainerItemProxy', {
            containerPortal: projectUuid,
            containerPortal_comment: 'Project object',
            proxyType: 1,
            remoteGlobalIDString: childUuid,
            remoteInfo: q(childName),
        }, 'PBXContainerItemProxy');
        const dependency = this.add('PBXTargetDependency', { target: childUuid, target_comment: childName, targetProxy: proxy, targetProxy_comment: 'PBXContainerItemProxy' }, 'PBXTargetDependency');
        this.objects.PBXNativeTarget[parentUuid].dependencies.push({ value: dependency, comment: 'PBXTargetDependency' });
    }
}

function readAppBuildSetting(pbx, appTargetUuid, key) {
    const target = pbx.objects.PBXNativeTarget[appTargetUuid];
    const list = pbx.objects.XCConfigurationList[target.buildConfigurationList];
    for (const ref of list.buildConfigurations) {
        const value = pbx.objects.XCBuildConfiguration[ref.value].buildSettings[key];
        if (value !== undefined) return value;
    }
    return undefined;
}

function watchSettings({ name, bundleId, plistName, versions, extra }) {
    return {
        PRODUCT_NAME: q(name),
        PRODUCT_BUNDLE_IDENTIFIER: q(bundleId),
        INFOPLIST_FILE: q(`${GROUP_DIR}/${plistName}`),
        CODE_SIGN_ENTITLEMENTS: q(`${GROUP_DIR}/${name}.entitlements`),
        GENERATE_INFOPLIST_FILE: 'NO',
        SDKROOT: 'watchos',
        SUPPORTED_PLATFORMS: q('watchos watchsimulator'),
        TARGETED_DEVICE_FAMILY: '4',
        WATCHOS_DEPLOYMENT_TARGET: WATCHOS_DEPLOYMENT_TARGET,
        SWIFT_VERSION: '5.0',
        CLANG_ENABLE_MODULES: 'YES',
        SKIP_INSTALL: 'YES',
        CODE_SIGN_STYLE: 'Automatic',
        MARKETING_VERSION: versions.marketing,
        CURRENT_PROJECT_VERSION: versions.project,
        ...extra,
    };
}

function addAppleTargets(project, bundleId) {
    const pbx = new Pbx(project);
    if (pbx.nativeTargetUuid(WATCH)) return;
    const appUuid = project.getFirstTarget().uuid;

    pbx.groupChildren = [];
    const groupUuid = pbx.add('PBXGroup', { children: pbx.groupChildren, name: GROUP_DIR, sourceTree: q('<group>') }, GROUP_DIR);
    pbx.objects.PBXGroup[project.getFirstProject().firstProject.mainGroup].children.push({ value: groupUuid, comment: GROUP_DIR });

    const sources = (files, phaseName = 'Sources') => files.map((file) => {
        const name = basename(file);
        return pbx.buildFile(pbx.fileRef(name, 'sourcecode.swift'), name, phaseName);
    });
    for (const name of [`${WATCH}-Info.plist`, `${WATCH_WIDGET}-Info.plist`]) pbx.fileRef(name, 'text.plist.xml');
    for (const name of [`${WATCH}.entitlements`, `${WATCH_WIDGET}.entitlements`]) pbx.fileRef(name, 'text.plist.entitlements');
    const assets = pbx.fileRef(`${WATCH}Assets.xcassets`, 'folder.assetcatalog');

    // iPhone app: intents + client.
    pbx.phaseOf(appUuid, 'PBXSourcesBuildPhase').files.push(...sources(PHONE_SOURCES));

    const versions = {
        marketing: readAppBuildSetting(pbx, appUuid, 'MARKETING_VERSION') ?? '1.0',
        project: readAppBuildSetting(pbx, appUuid, 'CURRENT_PROJECT_VERSION') ?? '1',
    };

    // Watch widget extension.
    const widgetProduct = pbx.product(`${WATCH_WIDGET}.appex`, q('wrapper.app-extension'));
    const widgetUuid = pbx.target({
        name: WATCH_WIDGET,
        productType: 'com.apple.product-type.app-extension',
        productRef: widgetProduct,
        productName: `${WATCH_WIDGET}.appex`,
        buildConfigurationList: pbx.configurationList(WATCH_WIDGET, watchSettings({
            name: WATCH_WIDGET,
            bundleId: `${bundleId}.watchkitapp.${WATCH_WIDGET}`,
            plistName: `${WATCH_WIDGET}-Info.plist`,
            versions,
            extra: { LD_RUNPATH_SEARCH_PATHS: q('$(inherited) @executable_path/Frameworks @executable_path/../../Frameworks') },
        })),
        buildPhases: [
            pbx.phase('PBXSourcesBuildPhase', 'Sources', sources(WATCH_WIDGET_SOURCES)),
            pbx.phase('PBXFrameworksBuildPhase', 'Frameworks', []),
            pbx.phase('PBXResourcesBuildPhase', 'Resources', []),
        ],
    });

    // Watch app, with the widget extension embedded.
    const watchProduct = pbx.product(`${WATCH}.app`, q('wrapper.application'));
    const embedWidget = pbx.buildFile(widgetProduct, `${WATCH_WIDGET}.appex`, 'Embed Foundation Extensions', { ATTRIBUTES: ['RemoveHeadersOnCopy'] });
    const watchUuid = pbx.target({
        name: WATCH,
        productType: 'com.apple.product-type.application',
        productRef: watchProduct,
        productName: `${WATCH}.app`,
        buildConfigurationList: pbx.configurationList(WATCH, watchSettings({
            name: WATCH,
            bundleId: `${bundleId}.watchkitapp`,
            plistName: `${WATCH}-Info.plist`,
            versions,
            extra: {
                ASSETCATALOG_COMPILER_APPICON_NAME: 'AppIcon',
                LD_RUNPATH_SEARCH_PATHS: q('$(inherited) @executable_path/Frameworks'),
            },
        })),
        buildPhases: [
            pbx.phase('PBXSourcesBuildPhase', 'Sources', sources(WATCH_SOURCES)),
            pbx.phase('PBXFrameworksBuildPhase', 'Frameworks', []),
            pbx.phase('PBXResourcesBuildPhase', 'Resources', [pbx.buildFile(assets, `${WATCH}Assets.xcassets`, 'Resources')]),
            pbx.phase('PBXCopyFilesBuildPhase', 'Embed Foundation Extensions', [embedWidget], { dstPath: q(''), dstSubfolderSpec: 13, name: q('Embed Foundation Extensions') }),
        ],
    });
    pbx.dependOn(watchUuid, widgetUuid, WATCH_WIDGET);

    // iPhone app embeds the watch app.
    const embedWatch = pbx.buildFile(watchProduct, `${WATCH}.app`, 'Embed Watch Content', { ATTRIBUTES: ['RemoveHeadersOnCopy'] });
    const embedPhase = pbx.phase('PBXCopyFilesBuildPhase', 'Embed Watch Content', [embedWatch], {
        dstPath: q('$(CONTENTS_FOLDER_PATH)/Watch'),
        dstSubfolderSpec: 16,
        name: q('Embed Watch Content'),
    });
    pbx.objects.PBXNativeTarget[appUuid].buildPhases.push(embedPhase);
    pbx.dependOn(appUuid, watchUuid, WATCH);
}

function withNovaAppleWatch(config) {
    const bundleId = config.ios && config.ios.bundleIdentifier;
    if (!bundleId) return config;
    const group = appGroupFor(bundleId);

    config = withInfoPlist(config, (mod) => {
        const url = aiguillageUrl();
        if (url) mod.modResults.NovaAiguillageURL = url;
        mod.modResults.NovaAppGroup = group;
        return mod;
    });

    config = withXcodeProject(config, (mod) => {
        writeFiles(mod.modRequest.platformProjectRoot, bundleId, group);
        addAppleTargets(mod.modResults, bundleId);
        return mod;
    });

    return config;
}

module.exports = withNovaAppleWatch;
module.exports.NOVA_APPLE_WIDGET_SOURCES = NOVA_APPLE_WIDGET_SOURCES;
