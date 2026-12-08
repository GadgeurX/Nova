import * as React from 'react';
import { Pressable, View } from 'react-native';
import { StyleSheet, useUnistyles } from 'react-native-unistyles';

import { MarkdownView } from '@/components/markdown/MarkdownView';
import { Icon } from '@/components/ui/icons/Icon';
import { Text } from '@/components/ui/text/Text';
import { Typography } from '@/constants/Typography';
import { t } from '@/text';
import { NOVA_SURVEILLANT_PREFIX } from '@/voice/nova/novaSurveillantMessage';

function surveillantBody(text: string): string {
  return text.trimStart().slice(NOVA_SURVEILLANT_PREFIX.length).trim();
}

/**
 * A "[Surveillant Nova]" message: a note from the PC about a child session, not Romain's words.
 * Shown as one quiet line that opens on a tap, so Nova's answers to Romain stand out.
 */
export const NovaSurveillantMessage = React.memo(function NovaSurveillantMessage(props: Readonly<{ text: string }>) {
  const { theme } = useUnistyles();
  const [expanded, setExpanded] = React.useState(false);
  const body = surveillantBody(props.text);
  const preview = body.split('\n').find((line) => line.trim())?.trim() ?? body;
  return (
    <View style={styles.container} testID="nova-surveillant-message">
      <Pressable
        onPress={() => setExpanded((value) => !value)}
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        accessibilityLabel={`${t('nova.unread.surveillant')}: ${preview}`}
        style={({ pressed }) => [styles.header, { opacity: pressed ? 0.7 : 1 }]}
      >
        <Icon name="eye" size={13} color={theme.colors.text.secondary} />
        <Text style={[styles.label, { color: theme.colors.text.secondary }]}>{t('nova.unread.surveillant')}</Text>
        {!expanded ? (
          <Text style={[styles.preview, { color: theme.colors.text.secondary }]} numberOfLines={1}>{preview}</Text>
        ) : <View style={styles.spacer} />}
        <Icon name={expanded ? 'caret-down' : 'caret-right'} size={12} color={theme.colors.text.secondary} />
      </Pressable>
      {expanded ? (
        <View style={styles.body}>
          <MarkdownView markdown={body} selectable />
        </View>
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create((theme) => ({
  container: {
    marginHorizontal: 16,
    marginVertical: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: theme.colors.surface.inset,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  label: {
    fontSize: 12,
    ...Typography.default('semiBold'),
  },
  preview: {
    flex: 1,
    fontSize: 12,
    ...Typography.default('regular'),
  },
  spacer: {
    flex: 1,
  },
  body: {
    paddingTop: 6,
  },
}));
