<script>
  import { Button, Field, Heading, Select, Stack, Text, TextInput } from "mudara/svelte";

  const priorities = [
    { value: "low", label: "Low priority" },
    { value: "normal", label: "Normal priority" },
    { value: "high", label: "High priority, needs a reviewer today" },
  ];

  let title = $state("");
  let priority = $state("normal");
  let saved = $state(false);
</script>

<main>
  <Stack gap="16px">
    <Heading level={1}>New task</Heading>
    <Field label="Task name" htmlFor="task-name">
      <TextInput id="task-name" bind:value={title} />
    </Field>
    <Field label="Priority" htmlFor="task-priority">
      <Select id="task-priority" bind:value={priority} options={priorities} />
    </Field>
    <Button onclick={() => (saved = true)}>Save task</Button>
    {#if saved}
      <Text tone="success">Saved: {title || "untitled"}</Text>
    {/if}
  </Stack>
</main>
