import { afterEach, describe, expect, it, vi } from 'vitest';

import { en } from './translations/en';
import { ru } from './translations/ru';
import { applyNovaBrandName } from '@/nova/brand/novaBrand';
import { hasTranslation, setPreferredLanguageFromSettings, t, tLoose } from './i18n';

describe('text/i18n', () => {
    afterEach(() => {
        setPreferredLanguageFromSettings(null);
    });

    it('translates the default language and nested function entries', () => {
        expect(t('tabs.inbox')).toBe(en.tabs.inbox);
        expect(t('promptLibrary.profileStacksSubtitle', { count: 2 })).toBe(en.promptLibrary.profileStacksSubtitle({ count: 2 }));
        expect(tLoose('tabs.inbox')).toBe(en.tabs.inbox);
    });

    it('uses the Antigravity product name for the agy backend', () => {
        expect(en.settingsProviders.plugins.agy.title).toBe('Antigravity');
        expect(en.agentInput.agent.agy).toBe('Antigravity');
        expect(en.profiles.aiBackend.agySubtitleExperimental).toBe('Antigravity CLI (experimental)');
    });

    it('reports missing keys without throwing', () => {
        expect(hasTranslation('tabs.inbox')).toBe(true);
        expect(hasTranslation('not.a.real.key')).toBe(false);
        expect(tLoose('not.a.real.key')).toBe('not.a.real.key');
    });

    it('resolves a non-default preferred language and returns to the default when it is cleared', () => {
        // Locale trees are materialized lazily, so a preferred language that is not the default is
        // the case that proves the right tree is reachable rather than silently falling back to `en`.
        expect(ru.tabs.inbox).not.toBe(en.tabs.inbox);

        setPreferredLanguageFromSettings('ru');
        expect(t('tabs.inbox')).toBe(ru.tabs.inbox);
        expect(t('promptLibrary.profileStacksSubtitle', { count: 2 })).toBe(
            ru.promptLibrary.profileStacksSubtitle({ count: 2 }),
        );

        setPreferredLanguageFromSettings(null);
        expect(t('tabs.inbox')).toBe(en.tabs.inbox);
    });

    it('ignores an unsupported preferred language instead of losing translations', () => {
        setPreferredLanguageFromSettings('kl');
        expect(t('tabs.inbox')).toBe(en.tabs.inbox);
    });
});

describe('text/i18n Nova brand', () => {
    afterEach(() => {
        vi.unstubAllEnvs();
        setPreferredLanguageFromSettings(null);
    });

    it('keeps the Happier name in the official build', () => {
        expect(t('settingsDesktop.trayQuit')).toBe(en.settingsDesktop.trayQuit);
    });

    it('shows Nova instead of Happier in a Nova build, French elision included', () => {
        vi.stubEnv('EXPO_PUBLIC_NOVA_BRAND', '1');
        expect(t('settingsDesktop.trayQuit')).toBe('Quit Nova');
        setPreferredLanguageFromSettings('fr');
        expect(t('settingsDesktop.trayQuit')).toBe('Quitter Nova');
        expect(tLoose('settingsDesktop.trayQuit')).toBe('Quitter Nova');
    });

    it('rewrites the elided French form and leaves lower-case technical names alone', () => {
        vi.stubEnv('EXPO_PUBLIC_NOVA_BRAND', '1');
        expect(applyNovaBrandName('le comportement d’Happier, qu\'Happier lance')).toBe('le comportement de Nova, que Nova lance');
        expect(applyNovaBrandName('npm i -g happier · happier.dev · HappierCli')).toBe('npm i -g happier · happier.dev · HappierCli');
    });
});
