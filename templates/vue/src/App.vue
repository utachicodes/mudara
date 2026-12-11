<script setup>
import { ref } from "vue";
import { Button, Field, Heading, Select, Stack, Text, TextInput } from "mudara/vue";

const priorities = [
  { value: "low", label: "Low priority" },
  { value: "normal", label: "Normal priority" },
  { value: "high", label: "High priority, needs a reviewer today" },
];

const title = ref("");
const priority = ref("normal");
const saved = ref(false);
</script>

<template>
  <main>
    <Stack gap="16px">
      <Heading :level="1">New task</Heading>
      <Field label="Task name" html-for="task-name">
        <TextInput id="task-name" v-model="title" />
      </Field>
      <Field label="Priority" html-for="task-priority">
        <Select id="task-priority" v-model="priority" :options="priorities" />
      </Field>
      <Button @click="saved = true">Save task</Button>
      <Text v-if="saved" tone="success">Saved: {{ title || "untitled" }}</Text>
    </Stack>
  </main>
</template>
