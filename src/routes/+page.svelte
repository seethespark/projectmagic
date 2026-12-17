<script lang="ts">
	import EmailPrompt from '#lib/components/EmailPrompt.svelte';
	import Landing from '#lib/components/Landing.svelte';
	import Overview from '#lib/components/Overview.svelte';

	let { data, form } = $props();
</script>

{#if data.landing}
	<Landing signup={data.signup} />
{:else}
	<Overview {data}>
		<EmailPrompt
			prompt={data.email}
			slack={data.slack}
			reason={form?.emailReason}
			typed={form?.typed}
		/>
	</Overview>
{/if}
