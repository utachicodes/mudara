<script>
  let { class: extra = "", children, ...rest } = $props();
</script>

<section {...rest} class={["md-card", extra]}>
  {@render children?.()}
</section>
