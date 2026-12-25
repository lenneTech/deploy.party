import { mount } from '@vue/test-utils';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { computed, ref, watch } from 'vue';

import Log from '../components/Log.vue';

const mountLog = (log: string[]) =>
  mount(Log, {
    global: { mocks: { $dayjs: (time: string) => ({ format: () => `formatted ${time}` }) } },
    props: { log, running: false },
  });

describe('Log', () => {
  // Nuxt imports these automatically
  beforeAll(() => {
    vi.stubGlobal('computed', computed);
    vi.stubGlobal('ref', ref);
    vi.stubGlobal('watch', watch);
  });

  afterAll(() => {
    vi.unstubAllGlobals();
  });

  it('shows a line with markup as text', () => {
    const line = 'before <b id="markup">bold</b> <img src="x"> &amp; after';
    const wrapper = mountLog([line]);

    expect(wrapper.text()).toContain(line);
    expect(wrapper.find('#markup').exists()).toBe(false);
    expect(wrapper.find('img').exists()).toBe(false);
  });

  it('shows the time and the line without its type', () => {
    const wrapper = mountLog(['[ERROR] - 2026-01-02T03:04:05.000Z build <failed>']);

    expect(wrapper.text()).toContain('formatted 2026-01-02T03:04:05.000Z');
    expect(wrapper.find('.text-red-600').text()).toBe('build <failed>');
  });
});
