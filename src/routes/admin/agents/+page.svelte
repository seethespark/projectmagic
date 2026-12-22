<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import { say } from '#lib/text.ts';

	let { data, form } = $props();
	const day = (at: string) => new Date(at).toLocaleDateString('en-GB', { dateStyle: 'medium' });
</script>

<svelte:head><title>{m.agents_page_title()}</title></svelte:head>

<p class="muted">{m.agents_intro()} <code>{data.endpoint}</code></p>

{#if form?.token}
	<div class="flash" role="status">
		<p>{m.agents_token_once()}</p>
		<p><code>{form.token}</code></p>
	</div>
{/if}
{#if form?.problem}<p class="flash error" role="alert">{say(form.problem)}</p>{/if}

{#if data.agents === null}
	<p class="muted">{m.sent_needs_migration()}</p>
{:else}
	{#if data.agents.length}
		<table class="data">
			<thead>
				<tr>
					<th>{m.agents_name()}</th><th>{m.agents_expires()}</th><th>{m.agents_last_used()}</th>
					<th></th>
				</tr>
			</thead>
			<tbody>
				{#each data.agents as a (a.id)}
					<tr>
						<td>{a.name}</td>
						<td>{a.expiresAt ? day(a.expiresAt) : m.agents_expired()}</td>
						<td class="muted">{a.lastUsed ? day(a.lastUsed) : m.agents_never()}</td>
						<td>
							<form method="POST" action="?/renew">
								<input type="hidden" name="id" value={a.id} />
								<button>{m.agents_renew()}</button>
							</form>
							<form method="POST" action="?/remove">
								<input type="hidden" name="id" value={a.id} />
								<button>{m.agents_remove()}</button>
							</form>
						</td>
					</tr>
				{/each}
			</tbody>
		</table>
	{:else}
		<p class="muted">{m.agents_none()}</p>
	{/if}
	<form method="POST" action="?/create">
		<label>{m.agents_name()} <input name="name" required value={form?.name ?? ''} /></label>
		<button>{m.agents_add()}</button>
	</form>
{/if}
