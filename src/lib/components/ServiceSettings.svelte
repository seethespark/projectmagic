<script lang="ts">
	// The service's settings on the admin's page (PM94): one small form each, so saving one changes
	// only that one.
	import { m } from '#lib/text.ts';
	import type { SettingRow } from '#lib/server/settings.ts';

	let {
		settings,
		form
	}: {
		settings: SettingRow[];
		form: { setting?: string; settingReason?: string; settingCleared?: boolean } | null;
	} = $props();

	// A message for each setting and group, by name: core/settings.test.ts proves they are all there.
	const words = m as unknown as Record<string, () => string>;
	const id = (name: string) => `setting_${name.replace('.', '_')}`;
	const groups = $derived(Object.entries(Object.groupBy(settings, (s) => s.name.split('.')[0])));
</script>

<section class="panel form" id="service">
	<h2>{m.settings_service()}</h2>
	<p class="muted small">{m.settings_service_intro()}</p>
	{#each groups as [group, rows] (group)}
		<h3>{words[`settings_group_${group}`]()}</h3>
		{#each rows ?? [] as s (s.name)}
			<form method="POST" action="?/setting#service" class="setting">
				<input type="hidden" name="name" value={s.name} />
				<label>
					<span
						><b>{words[id(s.name)]()}</b>
						<span class="muted small"
							>{!s.set
								? m.settings_not_set()
								: !s.hint
									? m.settings_is_set()
									: 'ending' in s.hint
										? m.settings_set_ending(s.hint)
										: m.settings_set_fingerprint(s.hint)}</span
						></span
					>
					{#if s.choices}
						<select name="value">
							{#if s.value === null}<option value="" selected></option>{/if}
							{#each s.choices as c (c)}<option value={c} selected={c === s.value}>{c}</option
								>{/each}
						</select>
					{:else if s.name === 'github.private_key'}
						<textarea name="value" rows="3" autocomplete="off" placeholder={m.settings_new_value()}
						></textarea>
					{:else if s.kind === 'secret'}
						<input
							type="password"
							name="value"
							autocomplete="new-password"
							placeholder={m.settings_new_value()}
						/>
					{:else}
						<input
							type={s.kind === 'number' ? 'number' : 'text'}
							name="value"
							value={s.value ?? ''}
							autocomplete="off"
						/>
					{/if}
					<small class="muted">{words[`${id(s.name)}_help`]()}</small>
				</label>
				{#if form?.setting === s.name}
					{#if form.settingReason}
						<p class="flash error" role="alert">{form.settingReason}</p>
					{:else}
						<p class="flash" role="status">
							{(form.settingCleared ? m.settings_cleared : m.settings_saved)({
								name: words[id(s.name)]()
							})}
						</p>
					{/if}
				{/if}
				<div class="buttons">
					<button class="button">{m.settings_save()}</button>
					{#if s.set && !s.required && !s.choices}
						<button class="button danger" name="clear" value="1">{m.settings_clear()}</button>
					{/if}
				</div>
			</form>
		{/each}
	{/each}
</section>

<style>
	.setting {
		margin-bottom: 1rem;
	}
	.buttons {
		display: flex;
		gap: 0.5rem;
		flex-wrap: wrap;
	}
</style>
