<script>
  let { value = $bindable(""), type = "text", invalid = false, id = undefined, class: extra = "", ...rest } = $props();
  const describedBy = $derived(id ? [rest["aria-describedby"], `${id}-hint`, `${id}-error`].filter(Boolean).join(" ") : rest["aria-describedby"]);
</script>

<input {...rest} {id} {type} bind:value class={["md-input", extra]} aria-describedby={describedBy || undefined} aria-invalid={invalid ? "true" : undefined} />
