<script>
  let { checked = $bindable(false), label = undefined, invalid = false, class: extra = "", children, ...rest } = $props();
</script>

<label class={["md-checkbox", extra]}>
  <input {...rest} type="checkbox" bind:checked class="md-checkbox__input" aria-invalid={invalid ? "true" : undefined} />
  <span class="md-checkbox__label">{#if label}{label}{:else}{@render children?.()}{/if}</span>
</label>
