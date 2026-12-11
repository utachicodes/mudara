<script>
  let { title, description = undefined, class: extra = "", children } = $props();
</script>

<div class={["md-empty", extra]}>
  <h3 class="md-text--lg md-heading">{title}</h3>
  {#if description}
    <p class="md-text--muted md-text--sm">{description}</p>
  {/if}
  {@render children?.()}
</div>
