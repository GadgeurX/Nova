import { DEFAULT_AGENT_ID } from '@happier-dev/agents';
import {
  NOVA_CONVERSATION_MODE,
  NOVA_VOICE_HOME,
  NOVA_VOICE_LANGUAGE,
  NOVA_VOICE_PROVIDER_ID,
  isNovaVoiceDefaultsBuild,
  lacksStoredValue,
  withNovaSttDefault,
  withNovaTtsDefault,
} from './novaVoiceDefaults';
import { z } from 'zod';
import { SecretStringSchema } from '../../encryption/secretSettings';
import { DEFAULT_ELEVENLABS_VOICE_ID } from '@/realtime/elevenlabs/defaults';
import { VoiceLocalSttSchema } from './voiceLocalSttSettings';
import { VoiceLocalTtsSchema } from './voiceLocalTtsSettings';

export const VoiceProviderIdSchema = z.enum([
  'off',
  'realtime_elevenlabs',
  'local_direct',
  'local_conversation',
]);

export type VoiceProviderId = z.infer<typeof VoiceProviderIdSchema>;

const VoicePrivacySchema = z.object({
  shareSessionSummary: z.boolean().default(true),
  shareRecentMessages: z.boolean().default(true),
  recentMessagesCount: z.number().int().min(0).max(50).default(3),
  shareToolNames: z.boolean().default(true),
  sharePermissionRequests: z.boolean().default(true),
  // Allow voice tools to list non-sensitive device inventory (recent workspaces, machines, servers).
  // When disabled, inventory/discovery voice tools should fail closed.
  shareDeviceInventory: z.boolean().default(true),
  // Privacy hardening: do not share file paths or tool arguments with voice providers by default.
  shareFilePaths: z.boolean().default(false),
  shareToolArgs: z.boolean().default(false),
});

const VoiceUiUpdatesSchema = z.object({
  activeSession: z.enum(['none', 'activity', 'summaries', 'snippets']).default('summaries'),
  otherSessions: z.enum(['none', 'activity', 'summaries', 'snippets']).default('activity'),
  snippetsMaxMessages: z.number().int().min(1).max(10).default(3),
  includeUserMessagesInSnippets: z.boolean().default(false),
  otherSessionsSnippetsMode: z.enum(['never', 'on_demand_only', 'auto']).default('on_demand_only'),
});

const VoiceUiSchema = z.object({
  scopeDefault: z.enum(['session', 'global']).default('global'),
  surfaceLocation: z.enum(['sidebar', 'session', 'auto']).default('auto'),
  activityFeedEnabled: z.boolean().default(false),
  activityFeedAutoExpandOnStart: z.boolean().default(false),
  updates: VoiceUiUpdatesSchema.prefault({}),
});

const VoiceRealtimeElevenLabsSchema = z.object({
  assistantLanguage: z.string().nullable().default(null),
  billingMode: z.enum(['happier', 'byo']).default('happier'),
  welcome: z
    .object({
      enabled: z.boolean().default(false),
      mode: z.enum(['immediate', 'on_first_turn']).default('immediate'),
      templateId: z.string().nullable().default(null),
    })
    .default({ enabled: false, mode: 'immediate', templateId: null }),
  tts: z
    .object({
      voiceId: z.string().default(DEFAULT_ELEVENLABS_VOICE_ID),
      modelId: z.string().nullable().default(null),
      voiceSettings: z
        .object({
          stability: z.number().min(0).max(1).nullable().default(null),
          similarityBoost: z.number().min(0).max(1).nullable().default(null),
          style: z.number().min(0).max(1).nullable().default(null),
          useSpeakerBoost: z.boolean().nullable().default(null),
          speed: z.number().min(0.5).max(2).nullable().default(null),
        })
        .prefault({}),
    })
    .prefault({}),
  byo: z
    .object({
      agentId: z.string().nullable().default(null),
      apiKey: SecretStringSchema.nullable().default(null),
    })
    .default({ agentId: null, apiKey: null }),
});

const LEGACY_HANDS_FREE_ENDPOINTING_DEFAULTS = {
  silenceMs: 450,
  minSpeechMs: 120,
} as const;

const CURRENT_HANDS_FREE_ENDPOINTING_DEFAULTS = {
  silenceMs: 5000,
  minSpeechMs: 1000,
} as const;

function migrateLegacyHandsFreeDefaults(raw: unknown): unknown {
  if (!raw || typeof raw !== 'object') return raw;
  const obj = raw as Record<string, unknown>;
  const endpointing = obj.endpointing;
  if (!endpointing || typeof endpointing !== 'object') return raw;

  const endpointingRecord = endpointing as Record<string, unknown>;
  const silenceMs = endpointingRecord.silenceMs;
  const minSpeechMs = endpointingRecord.minSpeechMs;
  const nextSilenceMs =
    silenceMs === LEGACY_HANDS_FREE_ENDPOINTING_DEFAULTS.silenceMs
      ? CURRENT_HANDS_FREE_ENDPOINTING_DEFAULTS.silenceMs
      : silenceMs;
  const nextMinSpeechMs =
    minSpeechMs === LEGACY_HANDS_FREE_ENDPOINTING_DEFAULTS.minSpeechMs
      ? CURRENT_HANDS_FREE_ENDPOINTING_DEFAULTS.minSpeechMs
      : minSpeechMs;

  if (nextSilenceMs === silenceMs && nextMinSpeechMs === minSpeechMs) {
    return raw;
  }

  return {
    ...obj,
    endpointing: {
      ...endpointingRecord,
      silenceMs: nextSilenceMs,
      minSpeechMs: nextMinSpeechMs,
    },
  };
}

const VoiceHandsFreeSchema = z.preprocess(
  migrateLegacyHandsFreeDefaults,
  z
    .object({
      enabled: z.boolean().default(false),
      endpointing: z
        .object({
          silenceMs: z.number().int().min(0).max(5000).default(CURRENT_HANDS_FREE_ENDPOINTING_DEFAULTS.silenceMs),
          minSpeechMs: z.number().int().min(0).max(5000).default(CURRENT_HANDS_FREE_ENDPOINTING_DEFAULTS.minSpeechMs),
        })
        .prefault({}),
    })
    .default({
      enabled: false,
      endpointing: {
        silenceMs: CURRENT_HANDS_FREE_ENDPOINTING_DEFAULTS.silenceMs,
        minSpeechMs: CURRENT_HANDS_FREE_ENDPOINTING_DEFAULTS.minSpeechMs,
      },
    }),
);

const VoiceLocalConversationSchema = z.object({
  conversationMode: z.enum(['direct_session', 'agent']).default('direct_session'),
  stt: VoiceLocalSttSchema.prefault({}),
  tts: VoiceLocalTtsSchema.prefault({}),
  networkTimeoutMs: z.number().int().min(1000).max(60000).default(15000),
  handsFree: VoiceHandsFreeSchema.prefault({}),
		  agent: z
		    .object({
		      backend: z.enum(['daemon', 'openai_compat']).default('daemon'),
		      agentSource: z.enum(['session', 'agent']).default('session'),
		      agentId: z.string().default(DEFAULT_AGENT_ID),
		      /**
		       * Where the local voice agent daemon run should be hosted.
		       *
		       * - auto: resolves a stable machine from recent/active sessions (does not roam automatically)
		       * - fixed: always use the configured machine id
		       */
		      machineTargetMode: z.enum(['auto', 'fixed']).default('auto'),
		      machineTargetId: z.string().nullable().default(null),
		      autoTargetMachineId: z.string().nullable().default(null),
		      /**
		       * Directory policy:
		       * - false: starting voice from a session uses the session root; sidebar uses voice home
		       * - true: always use voice home (disables session-root starts and teleport)
		       */
		      stayInVoiceHome: z.boolean().default(false),
		      /**
		       * Allow switching the voice agent's working directory to a session root (via UI/tool).
		       * When disabled, teleport actions should fail closed.
		       */
		      teleportEnabled: z.boolean().default(true),
		      /**
		       * Whether to keep per-root voice carriers warm for faster switching / resumability.
		       */
		      rootSessionPolicy: z.enum(['single', 'keep_warm']).default('single'),
		      maxWarmRoots: z.number().int().min(1).max(10).default(3),
		      /**
		       * Voice home is a stable, non-project directory for voice agent runs. This subdir name is
		       * appended under the target machine's `happyHomeDir`.
		       */
		      voiceHomeSubdirName: z.string().default('voice-agent'),
		      /**
		       * Optional absolute folder for the voice home, used instead of `happyHomeDir/voiceHomeSubdirName`
		       * (the agent then reads that folder's instructions). It runs on `voiceHomeMachine` (machine id,
		       * host or display name; the fixed target machine when null), never on another machine.
		       */
		      voiceHomeDirectory: z.string().nullable().default(null),
		      voiceHomeMachine: z.string().nullable().default(null),
		      /** Nova: the one voice conversation shared by every device (account setting, reused at each activation). */
		      voiceHomeConversationSessionId: z.string().nullable().default(null),
			      permissionPolicy: z.enum(['no_tools', 'read_only', 'full_access']).default('read_only'),
			      idleTtlSeconds: z.number().int().min(60).max(21600).default(1800),
			      bootstrapTimeoutMs: z.number().int().min(1000).max(300000).default(60000),
			      prewarmOnConnect: z.boolean().default(true),
			      resumabilityMode: z.enum(['replay', 'provider_resume']).default('replay'),
	      providerResume: z
	        .object({
	          fallbackToReplay: z.boolean().default(true),
	        })
	        .default({ fallbackToReplay: true }),
	      replay: z
	        .object({
	          strategy: z.enum(['recent_messages', 'summary_plus_recent']).default('recent_messages'),
	          recentMessagesCount: z.number().int().min(1).max(100).default(16),
	        })
	        .default({ strategy: 'recent_messages', recentMessagesCount: 16 }),
	      welcome: z
	        .object({
	          enabled: z.boolean().default(false),
	          mode: z.enum(['immediate', 'on_first_turn']).default('immediate'),
	          templateId: z.string().nullable().default(null),
	        })
	        .default({ enabled: false, mode: 'immediate', templateId: null }),
	      commitIsolation: z.boolean().default(false),
	      // Persist global voice agent conversation state for resumability across app reloads and daemon restarts.
	      transcript: z
        .object({
          persistenceMode: z.enum(['ephemeral', 'persistent']).default('ephemeral'),
          epoch: z.number().int().min(0).default(0),
        })
        .prefault({}),
	      chatModelSource: z.enum(['session', 'custom']).default('custom'),
	      chatModelId: z.string().default('default'),
	      commitModelSource: z.enum(['chat', 'session', 'custom']).default('chat'),
	      commitModelId: z.string().default('default'),
	      openaiCompat: z
        .object({
          chatBaseUrl: z.string().nullable().default(null),
          chatApiKey: SecretStringSchema.nullable().default(null),
          chatModel: z.string().default('default'),
          commitModel: z.string().default('default'),
          temperature: z.number().min(0).max(2).default(0.4),
          maxTokens: z.number().int().nullable().default(null),
        })
        .prefault({}),
      verbosity: z.enum(['short', 'balanced']).default('short'),
    })
    .prefault({}),
	  streaming: z
	    .object({
      enabled: z.boolean().default(true),
      ttsEnabled: z.boolean().default(true),
      ttsChunkChars: z.number().int().min(32).max(2000).default(200),
	      // Turn streaming (daemon voice agent) read loop tuning. Defaults preserve current behavior.
	      turnReadPollIntervalMs: z.number().int().min(10).max(500).default(25),
	      turnReadMaxEvents: z.number().int().min(1).max(256).default(64),
	      // Total budget for a single streamed turn. Keep large enough to allow long tool runs.
	      turnStreamTimeoutMs: z.number().int().min(1000).max(3600000).nullable().default(1800000),
	    })
	    .default({
	      enabled: true,
	      ttsEnabled: true,
	      ttsChunkChars: 200,
	      turnReadPollIntervalMs: 25,
	      turnReadMaxEvents: 64,
	      turnStreamTimeoutMs: 1800000,
	    }),
});

const VoiceLocalDirectSchema = z.object({
  stt: VoiceLocalSttSchema.prefault({}),
  tts: VoiceLocalTtsSchema.prefault({}),
  networkTimeoutMs: z.number().int().min(1000).max(60000).default(15000),
  handsFree: VoiceHandsFreeSchema.prefault({}),
});

export const VoiceSettingsSchema = z.object({
  providerId: VoiceProviderIdSchema.default('realtime_elevenlabs'),
  assistantLanguage: z.string().nullable().default(null),
  ui: VoiceUiSchema.prefault({}),
  privacy: VoicePrivacySchema.prefault({}),
  adapters: z
    .object({
      realtime_elevenlabs: VoiceRealtimeElevenLabsSchema.prefault({}),
      local_direct: VoiceLocalDirectSchema.prefault({}),
      local_conversation: VoiceLocalConversationSchema.prefault({}),
    })
    .prefault({}),
});

export type VoiceSettings = z.infer<typeof VoiceSettingsSchema>;

/**
 * Nova builds: Nova's voice setup is the default (local voice in French, Whisper STT, Edge TTS).
 * Each default applies only where the stored settings hold no value, so a choice is never replaced.
 */
function withNovaVoiceDefaults(base: VoiceSettings, rawVoice: unknown): VoiceSettings {
  const voice = rawVoice && typeof rawVoice === 'object' ? (rawVoice as Record<string, unknown>) : {};
  const rawAdapters = voice.adapters;
  const raw = rawAdapters && typeof rawAdapters === 'object' ? (rawAdapters as Record<string, unknown>) : {};
  base.adapters.local_direct = withNovaSttDefault(withNovaTtsDefault(base.adapters.local_direct, raw.local_direct), raw.local_direct);
  base.adapters.local_conversation = withNovaSttDefault(
    withNovaTtsDefault(base.adapters.local_conversation, raw.local_conversation),
    raw.local_conversation,
  );
  if (isNovaVoiceDefaultsBuild()) {
    if (lacksStoredValue(voice, 'providerId')) base.providerId = NOVA_VOICE_PROVIDER_ID;
    if (lacksStoredValue(voice, 'assistantLanguage')) base.assistantLanguage = NOVA_VOICE_LANGUAGE;
    if (lacksStoredValue(raw.local_conversation, 'conversationMode')) {
      base.adapters.local_conversation.conversationMode = NOVA_CONVERSATION_MODE;
    }
    const rawAgent = raw.local_conversation && typeof raw.local_conversation === 'object'
      ? (raw.local_conversation as Record<string, unknown>).agent
      : undefined;
    if (lacksStoredValue(rawAgent, 'voiceHomeDirectory')) {
      base.adapters.local_conversation.agent.voiceHomeDirectory = NOVA_VOICE_HOME.directory;
    }
    if (lacksStoredValue(rawAgent, 'voiceHomeMachine')) {
      base.adapters.local_conversation.agent.voiceHomeMachine = NOVA_VOICE_HOME.machine;
    }
    if (lacksStoredValue(rawAgent, 'permissionPolicy')) {
      base.adapters.local_conversation.agent.permissionPolicy = 'full_access';
    }
  }
  return base;
}

export const voiceSettingsDefaults: VoiceSettings = withNovaVoiceDefaults(VoiceSettingsSchema.parse({}), null);

// Tolerant parsing: keep valid sub-fields, drop invalid ones to defaults.
export function voiceSettingsParse(input: unknown): VoiceSettings {
  // Important: `voiceSettingsDefaults` contains nested objects. We must not shallow-clone and then
  // mutate nested fields, otherwise parsing can accidentally mutate global defaults.
  const base = VoiceSettingsSchema.parse({});
  if (!input || typeof input !== 'object') return withNovaVoiceDefaults(base, null);

  const raw = input as Record<string, unknown>;

  const providerId = VoiceProviderIdSchema.safeParse(raw.providerId);
  if (providerId.success) base.providerId = providerId.data;

  const assistantLanguage = z.string().nullable().safeParse(raw.assistantLanguage);
  if (assistantLanguage.success) base.assistantLanguage = assistantLanguage.data;

  if (raw.ui && typeof raw.ui === 'object') {
    const u = raw.ui as Record<string, unknown>;

    const scopeDefault = z.enum(['session', 'global']).safeParse(u.scopeDefault);
    if (scopeDefault.success) base.ui.scopeDefault = scopeDefault.data;

    const surfaceLocation = z.enum(['sidebar', 'session', 'auto']).safeParse(u.surfaceLocation);
    if (surfaceLocation.success) base.ui.surfaceLocation = surfaceLocation.data;

    const activityFeedEnabled = z.boolean().safeParse(u.activityFeedEnabled);
    if (activityFeedEnabled.success) base.ui.activityFeedEnabled = activityFeedEnabled.data;

    const activityFeedAutoExpandOnStart = z.boolean().safeParse(u.activityFeedAutoExpandOnStart);
    if (activityFeedAutoExpandOnStart.success) base.ui.activityFeedAutoExpandOnStart = activityFeedAutoExpandOnStart.data;

    if (u.updates && typeof u.updates === 'object') {
      const upd = u.updates as Record<string, unknown>;
      const activeSession = z.enum(['none', 'activity', 'summaries', 'snippets']).safeParse(upd.activeSession);
      if (activeSession.success) base.ui.updates.activeSession = activeSession.data;

      const otherSessions = z.enum(['none', 'activity', 'summaries', 'snippets']).safeParse(upd.otherSessions);
      if (otherSessions.success) base.ui.updates.otherSessions = otherSessions.data;

      const snippetsMaxMessages = z.number().int().safeParse(upd.snippetsMaxMessages);
      if (snippetsMaxMessages.success) {
        base.ui.updates.snippetsMaxMessages = Math.max(1, Math.min(10, snippetsMaxMessages.data));
      }

      const includeUserMessagesInSnippets = z.boolean().safeParse(upd.includeUserMessagesInSnippets);
      if (includeUserMessagesInSnippets.success) {
        base.ui.updates.includeUserMessagesInSnippets = includeUserMessagesInSnippets.data;
      }

      const otherSessionsSnippetsMode = z.enum(['never', 'on_demand_only', 'auto']).safeParse(upd.otherSessionsSnippetsMode);
      if (otherSessionsSnippetsMode.success) {
        base.ui.updates.otherSessionsSnippetsMode = otherSessionsSnippetsMode.data;
      }
    }
  }

  // privacy
  if (raw.privacy && typeof raw.privacy === 'object') {
    const p = raw.privacy as Record<string, unknown>;
    const parseBool = (k: keyof VoiceSettings['privacy']) => z.boolean().safeParse(p[k as string]);
    const parseInt = (k: keyof VoiceSettings['privacy']) => z.number().int().safeParse(p[k as string]);

    const s1 = parseBool('shareSessionSummary');
    if (s1.success) base.privacy.shareSessionSummary = s1.data;
    const s2 = parseBool('shareRecentMessages');
    if (s2.success) base.privacy.shareRecentMessages = s2.data;
    const s3 = parseInt('recentMessagesCount');
    if (s3.success) {
      const clamped = Math.max(0, Math.min(50, s3.data));
      base.privacy.recentMessagesCount = clamped;
    }
    const s4 = parseBool('shareToolNames');
    if (s4.success) base.privacy.shareToolNames = s4.data;
    const s5 = parseBool('sharePermissionRequests');
    if (s5.success) base.privacy.sharePermissionRequests = s5.data;
    const s6 = parseBool('shareDeviceInventory');
    if (s6.success) base.privacy.shareDeviceInventory = s6.data;
    const s7 = parseBool('shareFilePaths');
    if (s7.success) base.privacy.shareFilePaths = s7.data;
    const s8 = parseBool('shareToolArgs');
    if (s8.success) base.privacy.shareToolArgs = s8.data;
  }

  // Privacy hardening: never allow sharing file paths or tool args over voice transport.
  // This is intentionally enforced even if a persisted config attempts to enable it.
  base.privacy.shareFilePaths = false;
  base.privacy.shareToolArgs = false;

  // Adapters: an invalid field (for example an enum value written by a newer app) falls back to its own
  // default while sibling choices such as the STT/TTS providers survive.
  if (raw.adapters && typeof raw.adapters === 'object') {
    const a = raw.adapters as Record<string, unknown>;
    const rt = parseDroppingInvalidFields(VoiceRealtimeElevenLabsSchema, a.realtime_elevenlabs);
    if (rt) base.adapters.realtime_elevenlabs = rt;
    const ld = parseDroppingInvalidFields(VoiceLocalDirectSchema, a.local_direct);
    if (ld) base.adapters.local_direct = ld;
    const lc = parseDroppingInvalidFields(VoiceLocalConversationSchema, a.local_conversation);
    if (lc) base.adapters.local_conversation = lc;
  }

  return withNovaVoiceDefaults(base, raw);
}

const REMOVE = Symbol('remove');

/**
 * Removes the deepest value that exists on `path`: the rejected value itself, or the nearest existing
 * ancestor when the path leads through a missing key, an array, or a primitive, so the containing field
 * takes its default. Returns `REMOVE` when the given value itself must go.
 */
function omitAtPath(value: unknown, path: readonly PropertyKey[]): unknown {
  if (path.length === 0 || !value || typeof value !== 'object' || Array.isArray(value)) return REMOVE;
  const [key, ...rest] = path;
  const record = value as Record<PropertyKey, unknown>;
  if (!(key in record)) return REMOVE;
  const child = omitAtPath(record[key], rest);
  const next = { ...record };
  if (child === REMOVE) delete next[key];
  else next[key] = child;
  return next;
}

/**
 * Removes each value the schema rejects so it takes its schema default, then parses again. Every pass
 * removes at least one key or the whole value, so the loop ends; returns null when the whole value is
 * unusable.
 */
function parseDroppingInvalidFields<S extends z.ZodType>(schema: S, raw: unknown): z.output<S> | null {
  let candidate = raw;
  while (true) {
    const parsed = schema.safeParse(candidate);
    if (parsed.success) return parsed.data;
    // One issue per pass: removing a value can invalidate the paths of its sibling issues.
    const next = omitAtPath(candidate, parsed.error.issues[0]?.path ?? []);
    if (next === REMOVE) return null;
    candidate = next;
  }
}
