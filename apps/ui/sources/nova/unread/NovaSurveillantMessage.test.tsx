import * as React from 'react';
import { act } from 'react-test-renderer';
import { describe, expect, it } from 'vitest';

import { renderScreen } from '@/dev/testkit';

const { NovaSurveillantMessage } = await import('./NovaSurveillantMessage');

const TEXT = '[Surveillant Nova] La session « Build » a fini son tour.\n\nDétails : 42 tests verts.';

describe('NovaSurveillantMessage', () => {
  it('one quiet line without the prefix, the whole note on a tap', async () => {
    const screen = await renderScreen(<NovaSurveillantMessage text={TEXT} />);
    const collapsed = JSON.stringify(screen.tree.toJSON());
    expect(collapsed).not.toContain('[Surveillant Nova]');
    expect(collapsed).not.toContain('42 tests verts');

    const toggle = screen.tree.root.find((node) => node.props.accessibilityRole === 'button' && typeof node.props.onPress === 'function');
    expect(toggle.props.accessibilityState).toEqual({ expanded: false });
    await act(async () => toggle.props.onPress());

    expect(JSON.stringify(screen.tree.toJSON())).toContain('42 tests verts');
  });
});
