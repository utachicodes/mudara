<script>
  let { value = $bindable(""), rows = 4, invalid = false, id = undefined, class: extra = "", ...rest } = $props();
  const describedBy = $derived(id ? [rest["aria-describedby"], `${id}-hint`, `${id}-error`].filter(Boolean).join(" ") : rest["aria-describedby"]);
</script>

<textarea {...rest} {id} {rows} bind:value class={["md-input", extra]} aria-describedby={describedBy || undefined} aria-invalid={invalid ? "true" : undefined}></textarea>
