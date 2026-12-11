<script>
  let { value = $bindable(""), options = [], placeholder = undefined, required = false, invalid = false, id = undefined, class: extra = "", children, ...rest } = $props();
  const describedBy = $derived(id ? [rest["aria-describedby"], `${id}-hint`, `${id}-error`].filter(Boolean).join(" ") : rest["aria-describedby"]);
  const items = $derived(options.map((option) => (typeof option === "string" ? { value: option, label: option } : option)));
</script>

<span class="md-select-wrap">
  <select {...rest} {id} {required} bind:value class={["md-select", extra]} aria-describedby={describedBy || undefined} aria-invalid={invalid ? "true" : undefined}>
    {#if placeholder}
      <option value="" disabled={required ? true : undefined}>{placeholder}</option>
    {/if}
    {#each items as item (item.value)}
      <option value={item.value} disabled={item.disabled}>{item.label}</option>
    {/each}
    {@render children?.()}
  </select>
  <span class="md-select-chevron" aria-hidden="true"></span>
</span>
