<script lang="ts">
	// Test only: the root layout around the page, as SvelteKit mounts them, so a browser
	// spec sees what +layout.svelte sets for every route (lucide's nonScalingStroke).
	import Layout from '../../../routes/+layout.svelte';
	import Page from '../../../routes/+page.svelte';
</script>

<Layout params={{}} data={{}}>
	<Page />
</Layout>
