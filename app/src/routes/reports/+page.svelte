<script lang="ts">
	let { data } = $props();

	const current = $derived(data.groups.filter((g) => g.year >= data.thisYear));
	const previous = $derived(data.groups.filter((g) => g.year < data.thisYear));
</script>

<h1>Reports</h1>

{#snippet item(g: (typeof data.groups)[number])}
	<div class="card item">
		<span class="badge">{g.type === 'choir' ? 'Choir' : 'Class'}</span>
		<strong>{g.name}</strong>
		<span class="muted">{g.year}</span>
		<span class="links">
			<a href={`/reports/${g.id}`}>Attendance</a>
			{#if g.type === 'class'}<a href={`/reports/${g.id}/homework`}>Homework</a>{/if}
		</span>
	</div>
{/snippet}

{#if data.groups.length === 0}
	<p class="muted">You have no groups yet. Ask an admin to add you to one.</p>
{:else}
	<div class="list">
		{#each current as g (g.id)}{@render item(g)}{/each}
	</div>
	{#if previous.length}
		<h2>Previous years</h2>
		<div class="list">
			{#each previous as g (g.id)}{@render item(g)}{/each}
		</div>
	{/if}
{/if}

<style>
	.list {
		display: grid;
		gap: 0.5rem;
	}
	.item {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem 1rem;
		align-items: center;
		min-height: 56px;
	}
	.links {
		display: flex;
		gap: 1rem;
		margin-left: auto;
	}
	.badge {
		font-size: 0.75rem;
		border: 1px solid var(--border);
		border-radius: 999px;
		padding: 0.1rem 0.6rem;
		color: var(--muted);
	}
</style>
