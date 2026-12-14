<script lang="ts">
	import { enhance } from '$app/forms';

	let { data, form } = $props();

	const years = $derived.by(() => {
		const byYear = new Map<number, typeof data.groups>();
		for (const g of data.groups) byYear.set(g.year, [...(byYear.get(g.year) ?? []), g]);
		return [...byYear.entries()];
	});
</script>

<h1>Groups</h1>
<p class="muted">
	Groups cannot be deleted, because that would remove their sessions and attendance.
</p>

<h2>Create a group</h2>
<form method="POST" action="?/create" use:enhance class="card row">
	<label>
		Type
		<select name="type" required>
			<option value="choir">Choir</option>
			<option value="class">Class</option>
		</select>
	</label>
	<label>Name <input name="name" required maxlength="100" autocomplete="off" /></label>
	<label>Year <input type="number" name="year" value={data.thisYear} min="2020" max="2100" required /></label>
	<button class="primary" type="submit">Create</button>
	{#if form?.form === 'create' && form.error}
		<p class="error" role="status">{form.error}</p>
	{/if}
</form>

{#each years as [year, list] (year)}
	<h2>{year}</h2>
	<div class="list">
		{#each list as g (g.id)}
			<a class="card item" href={`/admin/groups/${g.id}`}>
				<span class="badge">{g.type === 'choir' ? 'Choir' : 'Class'}</span>
				<strong>{g.name}</strong>
				<span class="muted">{g.memberCount} {g.memberCount === 1 ? 'member' : 'members'}</span>
			</a>
		{/each}
	</div>
{:else}
	<p class="muted">No groups yet.</p>
{/each}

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
		color: inherit;
		text-decoration: none;
	}
	.item strong {
		flex: 1 1 12rem;
	}
	.badge {
		border: 1px solid var(--border);
		border-radius: 999px;
		padding: 0 0.5rem;
		font-size: 0.85rem;
	}
	p {
		margin: 0.5rem 0;
	}
</style>
