<script lang="ts">
	import { m } from '#lib/text.ts';
	import Words from '#lib/components/Words.svelte';
	import { page } from '$app/state';
	import { goto } from '$app/navigation';

	let { data } = $props();
	const repo = $derived(page.params.repo!);
	let article = $state<HTMLElement>();

	// Mermaid diagrams (PM8): a ```mermaid fence arrives as code.language-mermaid in sanitised
	// HTML, and is drawn in the browser. Mermaid loads only on a page that has one, and runs with
	// its strict security level, so a diagram can't carry script or click handlers.
	$effect(() => {
		void data.html;
		const blocks = article?.querySelectorAll<HTMLElement>('pre > code.language-mermaid');
		if (!blocks?.length) return;
		let cancelled = false;
		(async () => {
			const { default: mermaid } = await import('mermaid');
			const dark = matchMedia('(prefers-color-scheme: dark)').matches;
			// Mermaid 12's default look adds shadows and squared edges; classic with dagre draws as 11
			// did, flat and bordered like the rest of the page (PM63).
			mermaid.initialize({
				startOnLoad: false,
				securityLevel: 'strict',
				theme: dark ? 'dark' : 'neutral',
				look: 'classic',
				layout: 'dagre'
			});
			let n = 0;
			for (const code of blocks) {
				const pre = code.parentElement!;
				try {
					const { svg } = await mermaid.render(
						`mermaid-${Date.now()}-${n++}`,
						code.textContent ?? ''
					);
					if (cancelled) return;
					const figure = document.createElement('div');
					figure.className = 'diagram';
					figure.innerHTML = svg;
					pre.replaceWith(figure);
				} catch (e) {
					// Leave the source showing, with what mermaid said.
					pre.insertAdjacentHTML(
						'afterend',
						`<p class="diagram-error">This diagram has an error: ${String(
							(e as Error).message ?? e
						).replace(/[<&]/g, ' ')}</p>`
					);
				}
			}
		})();
		return () => {
			cancelled = true;
		};
	});

	// The tree: directories as headings, files beneath, in the order selectDocs gives.
	const tree = $derived.by(() => {
		// eslint-disable-next-line svelte/prefer-svelte-reactivity -- local to the derivation
		const groups = new Map<string, string[]>();
		for (const p of data.docs) {
			const dir = p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '';
			groups.set(dir, [...(groups.get(dir) ?? []), p]);
		}
		return [...groups].sort(([a], [b]) => (a === '' ? -1 : b === '' ? 1 : a.localeCompare(b)));
	});
	const name = (p: string) => p.slice(p.lastIndexOf('/') + 1);
	// Names from the files and GitHub: the same in every language.
	const DOCS_KEY = 'docs';
</script>

{#snippet docsKey()}<code>{DOCS_KEY}</code>{/snippet}

<svelte:head
	><title
		>{m.project_docs_title({
			name: data.path ?? m.project_docs_tab(),
			project: page.data.project.name
		})}</title
	></svelte:head
>

<div class="docs">
	<nav class="tree" aria-label={m.ui_project_documents()}>
		<label class="label" for="ref">{m.ui_project_branch()}</label>
		<select
			id="ref"
			value={data.ref}
			onchange={(e) =>
				goto(
					`/p/${repo}/docs${e.currentTarget.value === data.branches[0] ? '' : `?ref=${encodeURIComponent(e.currentTarget.value)}`}`
				)}
		>
			{#each data.branches as b (b)}<option value={b}>{b}</option>{/each}
		</select>
		{#each tree as [dir, files] (dir)}
			{#if dir}<div class="dir mono">{dir}/</div>{/if}
			{#each files as f (f)}
				<a
					class:nested={!!dir}
					href="/p/{repo}/docs/{f}{data.query}"
					aria-current={f === data.path ? 'page' : undefined}>{name(f)}</a
				>
			{/each}
		{/each}
		{#if !data.docs.length}<p class="muted small">
				<Words message={m.project_no_documents} parts={{ key: docsKey }} />
			</p>{/if}
	</nav>

	{#if data.html}
		<article bind:this={article}>
			<p class="path mono muted">
				{data.path}{#if data.ref !== data.branches[0]}
					{m.project_on_branch({ branch: data.ref })}{/if} ·
				<a href={data.githubUrl}>{m.ui_project_github()}</a>{#if data.canEdit}
					· <a href="/p/{repo}/edit-doc/{data.path}">{m.ui_project_edit()}</a>{/if}
			</p>
			<div class="prose">{@html data.html}</div>
		</article>
		{#if data.toc.length}
			<nav class="toc" aria-label={m.ui_project_on_this_page()}>
				<div class="label">{m.ui_project_on_this_page()}</div>
				{#each data.toc as t, ix (ix)}<a class="d{t.depth}" href="#{t.id}">{t.text}</a>{/each}
			</nav>
		{/if}
	{/if}
</div>

<style>
	:global(.diagram) {
		overflow-x: auto;
		margin: 1rem 0;
	}
	:global(.diagram svg) {
		max-width: 100%;
		height: auto;
	}
	:global(.diagram-error) {
		color: var(--danger);
		font-size: 13px;
	}

	.docs {
		display: grid;
		grid-template-columns: 15rem minmax(0, 1fr) 14rem;
		gap: 2rem;
		align-items: start;
	}
	.tree,
	.toc {
		position: sticky;
		top: 4rem;
		display: flex;
		flex-direction: column;
		gap: 1px;
		font-size: 13px;
		max-height: calc(100vh - 5rem);
		overflow-y: auto;
	}
	select {
		margin: 0.3rem 0 0.8rem;
		border: 1px solid var(--line-strong);
		background: var(--card);
		border-radius: var(--radius);
		padding: 0.25rem 0.4rem;
	}
	.dir {
		margin-top: 0.6rem;
		color: var(--text-3);
		font-size: 12px;
	}
	.tree a,
	.toc a {
		text-decoration: none;
		padding: 0.2rem 0.5rem;
		border-radius: 4px;
		color: var(--text-2);
	}
	.tree a.nested {
		padding-left: 1rem;
	}
	.tree a[aria-current='page'] {
		background: var(--surface-3);
		color: var(--text);
		font-weight: 500;
	}
	.tree a:hover,
	.toc a:hover {
		color: var(--text);
	}
	.toc a.d3 {
		padding-left: 1.1rem;
		font-size: 12.5px;
	}
	.path {
		font-size: 12px;
		margin: 0 0 1rem;
	}
	.mono {
		font-family: var(--mono);
	}
	.small {
		font-size: 12.5px;
	}
	article :global(h2),
	article :global(h3) {
		scroll-margin-top: 4.5rem;
	}
	@media (max-width: 1200px) {
		.docs {
			grid-template-columns: 13rem minmax(0, 1fr);
		}
		.toc {
			display: none;
		}
	}
	@media (max-width: 760px) {
		.docs {
			grid-template-columns: 1fr;
		}
		.tree {
			position: static;
			max-height: none;
		}
	}
</style>
