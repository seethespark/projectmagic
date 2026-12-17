<script lang="ts">
	// A screenshot of the demo on the home page, which opens the page it shows. scripts/screenshots.ts
	// takes each one light and dark, for a desktop and a phone, and records their sizes.
	import sizes from '#lib/assets/home/sizes.json';

	const files = import.meta.glob<string>('../assets/home/*.webp', {
		eager: true,
		import: 'default'
	});

	let {
		name,
		href,
		alt,
		eager = false
	}: {
		name: 'overview';
		href: string;
		alt: string;
		/** For one in the first screen. */
		eager?: boolean;
	} = $props();
	const src = (suffix: string) => files[`../assets/home/${name}${suffix}.webp`];
	const desktop = $derived(sizes[name]);
	const phone = $derived(sizes[`${name}-phone`]);
</script>

<a {href}>
	<picture>
		<source
			media="(max-width: 600px) and (prefers-color-scheme: dark)"
			srcset={src('-phone-dark')}
			{...phone}
		/>
		<source media="(max-width: 600px)" srcset={src('-phone')} {...phone} />
		<source media="(prefers-color-scheme: dark)" srcset={src('-dark')} {...desktop} />
		<img src={src('')} {alt} {...desktop} loading={eager ? 'eager' : 'lazy'} />
	</picture>
</a>

<style>
	a {
		display: block;
		border-radius: 12px;
	}
	a:hover {
		box-shadow: 0 0 0 3px var(--surface-3);
	}
	img {
		display: block;
		width: 100%;
		height: auto;
	}
</style>
