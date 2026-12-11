<script>
  let { label, htmlFor = undefined, hint = undefined, error = undefined, required = false, class: extra = "", children } = $props();
</script>

<div class={["md-field", extra]}>
  <label class="md-field__label" for={htmlFor}>{label}{required ? " *" : ""}</label>
  {@render children?.()}
  {#if hint}
    <p class="md-field__hint" id={htmlFor ? `${htmlFor}-hint` : undefined}>{hint}</p>
  {/if}
  <p class="md-field__error" id={htmlFor ? `${htmlFor}-error` : undefined} role="alert" hidden={!error}>{error ?? ""}</p>
</div>
