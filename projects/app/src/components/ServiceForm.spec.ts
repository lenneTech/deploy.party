import { type VueWrapper, flushPromises, mount } from '@vue/test-utils';
import { watchDebounced } from '@vueuse/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { computed, onMounted, ref, watch } from 'vue';

import * as directusDatabase from '~/utils/directus-database';

import FormInput from './Form/FormInput.vue';
import FormSelect from './Form/FormSelect.vue';
import FormRow from './FormRow.vue';
import ServiceForm from './ServiceForm.vue';

const update = vi.fn();

// What Nuxt imports on its own
const autoImports = {
  computed,
  onMounted,
  ref,
  useNotification: () => ({ notify: vi.fn() }),
  useUpdateContainerMutation: update,
  watch,
  watchDebounced,
  ...directusDatabase,
};

async function mountForm() {
  const form = mount(ServiceForm, {
    global: { components: { FormInput, FormRow, FormSelect }, stubs: { BaseToggle: true, FormCode: true } },
    props: {
      container: {
        databaseImage: 'postgis/postgis:17-3.7',
        databaseVolume: 'database17',
        name: 'cms',
        type: 'DIRECTUS',
        url: 'cms.example.org',
      } as any,
      containerId: 'id',
      disabled: false,
    },
  });
  // The fields of a type appear once the type is known
  await flushPromises();
  return form;
}

/** Changes a field like a user and waits for the automatic saving */
async function change(form: VueWrapper, name: string, value: string) {
  const field = form.get(`[name="${name}"]`);
  await field.trigger('focus');
  await field.setValue(value);
  await flushPromises();
  await vi.advanceTimersByTimeAsync(1000);
  await flushPromises();
}

const value = (form: VueWrapper, name: string) => (form.get(`[name="${name}"]`).element as HTMLInputElement).value;
const lastInput = () => update.mock.lastCall?.[0].input;

describe('database settings in the form of a service', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    update.mockReset().mockResolvedValue({ data: { id: 'id' }, error: null });
    for (const [name, item] of Object.entries(autoImports)) {
      vi.stubGlobal(name, item);
    }
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('keeps them when the type changes and changes back', async () => {
    const form = await mountForm();

    await change(form, 'type', 'ADMINER');
    expect(lastInput()).toMatchObject({ type: 'ADMINER' });
    expect(lastInput()).not.toHaveProperty('databaseImage');
    expect(lastInput()).not.toHaveProperty('databaseVolume');

    await change(form, 'type', 'DIRECTUS');
    expect(update).toHaveBeenCalledTimes(2);
    expect(lastInput()).toMatchObject({ type: 'DIRECTUS' });
    expect(lastInput()).not.toHaveProperty('databaseImage');
    expect(lastInput()).not.toHaveProperty('databaseVolume');
    expect(value(form, 'databaseImage')).toBe('postgis/postgis:17-3.7');
    expect(value(form, 'databaseVolume')).toBe('database17');
  });

  it('saves again after the server refused another type', async () => {
    const form = await mountForm();
    // Like the API for a service that was created with its own database
    update.mockImplementation(async ({ input }) =>
      input.type !== 'DIRECTUS' || input.databaseImage === null
        ? { data: null, error: new Error('refused') }
        : { data: { id: 'id' }, error: null },
    );

    await change(form, 'type', 'ADMINER');
    await change(form, 'type', 'DIRECTUS');
    await change(form, 'url', 'new.example.org');

    expect(lastInput()).toMatchObject({ type: 'DIRECTUS', url: 'new.example.org' });
    expect(lastInput()).not.toHaveProperty('databaseImage');
    expect(lastInput()).not.toHaveProperty('databaseVolume');
  });

  it('does not let a hidden invalid value block another type', async () => {
    const form = await mountForm();

    await change(form, 'databaseImage', 'postgres:17');
    expect(update).not.toHaveBeenCalled();

    await change(form, 'type', 'ADMINER');
    expect(lastInput()).toMatchObject({ type: 'ADMINER' });
    expect(lastInput()).not.toHaveProperty('databaseImage');
  });

  it('sends what the user changed, also when emptied', async () => {
    const form = await mountForm();

    await change(form, 'databaseImage', 'postgis/postgis:17-3.6');
    expect(lastInput()).toMatchObject({ databaseImage: 'postgis/postgis:17-3.6' });
    expect(lastInput()).not.toHaveProperty('databaseVolume');

    await change(form, 'databaseImage', '');
    await change(form, 'databaseVolume', '');
    expect(lastInput()).toMatchObject({ databaseImage: null, databaseVolume: null });
  });
});
