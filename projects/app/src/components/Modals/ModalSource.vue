<script setup lang="ts">
import type { InputFields } from '#base-types/fields';

import { toTypedSchema } from '@vee-validate/yup';
import { useForm } from 'vee-validate';
import { object, string } from 'yup';

import type { Source, SourceInput, SourceType } from '~/base/default';
import type { ModalContext } from '~/composables/use-modal';

import { useCreateSourceMutation, useUpdateSourceMutation } from '~/base';

const props = defineProps<{ context: ModalContext<{ source: Source }> }>();
const { close } = useModal();
const { host } = useRuntimeConfig().public;
const source = computed(() => props.context.data?.source);
/** A new SSH source stays open after creating it: its public key is what the repository owner needs. */
const created = ref<Source | null>(null);
const current = computed(() => created.value ?? source.value);
const typeOptions = [
  { label: 'Github', value: 'GITHUB' },
  { label: 'Gitlab', value: 'GITLAB' },
  { label: 'Git (SSH)', value: 'SSH' },
];
const sourceFields: InputFields<Source>[] = [
  'id',
  'name',
  'type',
  'url',
  'sshPublicKey',
  'sshKnownHosts',
  'webhookSecret',
];

/**
 * GitLab and GitHub need URL and token for their API; an SSH source needs neither. The schema is rebuilt
 * per type instead of using yup's `when`, so vee-validate can tell the required fields (the `*` in the label).
 */
const selectedType = ref(source.value?.type ?? 'GITLAB');
const isSsh = computed(() => selectedType.value === 'SSH');
const formSchema = computed(() =>
  toTypedSchema(
    object({
      name: string().required(),
      sshKnownHosts: string().nullable(),
      token: isSsh.value ? string().nullable() : string().required(),
      type: string().default('GITLAB').required(),
      url: isSsh.value ? string().nullable() : string().url().required(),
    }),
  ),
);

const { handleSubmit, isSubmitting, values } = useForm({
  initialValues: source.value,
  validationSchema: formSchema,
});
watch(
  () => values.type,
  (type) => {
    selectedType.value = type ?? 'GITLAB';
  },
);

function copy(text: null | string | undefined, what: string) {
  if (!text) {
    return;
  }
  useNuxtApp().$copyToClipboard(text);
  useNotification().notify({ text: `${what} copied to clipboard`, title: 'Success', type: 'success' });
}

interface SourceFormValues {
  name?: null | string;
  sshKnownHosts?: null | string;
  token?: null | string;
  type?: null | string;
  url?: null | string;
}

/**
 * What the API gets: an SSH source has no URL and token, a GitLab or GitHub source no host key. An empty
 * host key field is sent as '', which the API stores as "no host key".
 */
function inputOf(formValues: SourceFormValues): SourceInput {
  const name = formValues.name ?? undefined;
  const type = formValues.type as SourceType;
  return type === 'SSH'
    ? { name, sshKnownHosts: formValues.sshKnownHosts ?? '', type }
    : { name, token: formValues.token ?? undefined, type, url: formValues.url ?? undefined };
}

const onSubmit = handleSubmit(async (formValues) => {
  if (current.value) {
    const { data, error } = await useUpdateSourceMutation(
      { id: current.value.id as string, input: inputOf(formValues) },
      sourceFields,
    );
    if (!data) {
      useNotification().notify({
        text: error?.message ?? 'The source could not be saved.',
        title: 'Error',
        type: 'error',
      });
    }

    if (data) {
      close();
      useNotification().notify({ text: 'Successfully updated this source.', title: 'Well done', type: 'success' });
    }
  } else {
    const { teamState } = useTeamState();
    const { data, error } = await useCreateSourceMutation(
      { input: { ...inputOf(formValues), name: formValues.name as string, team: teamState.value.id as string } },
      sourceFields,
    );
    if (!data) {
      useNotification().notify({
        text: error?.message ?? 'The source could not be saved.',
        title: 'Error',
        type: 'error',
      });
    }

    if (data) {
      useNotification().notify({ text: 'Successfully created this source.', title: 'Well done', type: 'success' });
      if (data.type === 'SSH') {
        created.value = data;
      } else {
        close();
      }
    }
  }
});
</script>

<template>
  <BaseModal
    class="p-6"
    :show="context.show"
    :show-inner="context.showInner"
    :size="context.size"
    @cancel="context.closable ? close() : null"
  >
    <div>
      <div class="relative">
        <h1 class="text-xl text-secondary-100 mb-5">Source</h1>
        <div class="absolute right-0 top-0">
          <button
            type="button"
            class="rounded-md text-3xl text-secondary-150 hover:text-primary focus:outline-none"
            @click="close()"
          >
            <span class="sr-only">Close</span>
            <span class="i-bi-x"></span>
          </button>
        </div>
      </div>

      <form @submit="onSubmit">
        <FormInput label="Name" name="name" type="text" />
        <FormSelect label="Type" name="type" :options="typeOptions" />
        <template v-if="isSsh">
          <div class="mb-4">
            <FormTextarea
              label="Host key of the Git server"
              name="sshKnownHosts"
              :rows="3"
              placeholder="git.example.com ssh-ed25519 AAAA…"
            />
            <small class="block text-foreground/50 text-xs font-light"
              >known_hosts line(s), e.g. from ssh-keyscan. Check the fingerprint with the owner of the Git server.
              Clones accept only this key.</small
            >
          </div>
        </template>
        <template v-else>
          <div class="relative mb-7">
            <FormInput label="URL" name="url" type="text" />
            <small class="text-foreground/50 text-xs font-light absolute -bottom-3"
              >For Github enter your profile url for example: https://github.com/pascal-klesse</small
            >
          </div>
          <FormInput label="Token" name="token" type="text" />
        </template>

        <div v-if="isSsh && current?.sshPublicKey" class="mt-6 space-y-4 rounded-md p-4 ring-1 ring-inset ring-border">
          <p class="text-sm text-foreground/70">
            Give the repository owner the public key (read access) and the webhook address with its secret (push events
            of the deployed branch).
          </p>
          <div>
            <div class="flex items-center justify-between text-sm font-medium text-foreground">
              Public key
              <button type="button" class="text-xs text-primary" @click="copy(current?.sshPublicKey, 'Public key')">
                Copy
              </button>
            </div>
            <code
              class="mt-1 block break-all rounded bg-background p-2 text-xs text-foreground ring-1 ring-inset ring-border"
              >{{ current.sshPublicKey }}</code
            >
          </div>
          <div>
            <div class="flex items-center justify-between text-sm font-medium text-foreground">
              Webhook URL
              <button type="button" class="text-xs text-primary" @click="copy(`${host}/webhook`, 'Webhook URL')">
                Copy
              </button>
            </div>
            <code
              class="mt-1 block break-all rounded bg-background p-2 text-xs text-foreground ring-1 ring-inset ring-border"
              >{{ host }}/webhook</code
            >
          </div>
          <div class="flex items-center justify-between text-sm font-medium text-foreground">
            Webhook secret (X-Gitlab-Token)
            <button type="button" class="text-xs text-primary" @click="copy(current?.webhookSecret, 'Webhook secret')">
              Copy
            </button>
          </div>
        </div>

        <div class="mt-5 sm:flex sm:flex-row-reverse">
          <FormSubmit :label="current ? 'Update' : 'Create'" :is-submitting="isSubmitting" />
        </div>
      </form>
    </div>
  </BaseModal>
</template>
