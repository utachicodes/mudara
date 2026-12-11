import { useState } from "react";
import { Button, Field, Heading, Select, Stack, Text, TextInput } from "mudara/react";

const PRIORITIES = [
  { value: "low", label: "Low priority" },
  { value: "normal", label: "Normal priority" },
  { value: "high", label: "High priority, needs a reviewer today" },
];

export default function App() {
  const [title, setTitle] = useState("");
  const [priority, setPriority] = useState("normal");
  const [saved, setSaved] = useState(false);

  return (
    <main>
      <Stack gap="16px">
        <Heading level={1}>New task</Heading>
        <Field label="Task name" htmlFor="task-name">
          <TextInput id="task-name" value={title} onChange={(event) => setTitle(event.target.value)} />
        </Field>
        <Field label="Priority" htmlFor="task-priority">
          <Select id="task-priority" value={priority} options={PRIORITIES} onChange={(event) => setPriority(event.target.value)} />
        </Field>
        <Button onClick={() => setSaved(true)}>Save task</Button>
        {saved ? <Text tone="success">Saved: {title || "untitled"}</Text> : null}
      </Stack>
    </main>
  );
}
