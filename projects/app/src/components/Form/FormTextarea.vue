<script setup lang="ts">
import { ErrorMessage, useField } from 'vee-validate';

const props = defineProps<{
  disabled?: boolean;
  label?: string;
  name: string;
  placeholder?: string;
  rows?: number;
}>();

const { handleBlur, handleChange, meta, setTouched, value } = useField<null | string>(() => props.name);
</script>

<template>
  <div class="mt-3">
    <label v-if="label" :for="name" class="block text-sm font-medium leading-6 text-foreground"
      >{{ label }}{{ meta.required ? '*' : '' }}</label
    >
    <div class="relative mt-2 pb-2">
      <textarea
        :id="name"
        v-model="value"
        :name="name"
        :rows="rows ?? 4"
        :disabled="disabled"
        spellcheck="false"
        class="bg-background block w-full rounded-md border-0 py-1.5 font-mono text-xs text-foreground shadow-sm ring-1 ring-inset ring-border placeholder:text-gray-400 focus:ring-1 focus:ring-inset focus:ring-primary-500"
        :placeholder="placeholder"
        @blur="handleBlur"
        @focus="setTouched(true)"
        @change="handleChange"
      ></textarea>
      <ErrorMessage class="absolute -bottom-2 text-xs font-light text-red-600" :name="name" />
    </div>
  </div>
</template>
