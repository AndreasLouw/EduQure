<script lang="ts">
	import { enhance } from '$app/forms';
	import { GRADES } from '$lib/grades';

	let { data, form } = $props();
</script>

<h1>Learners</h1>
<p class="muted">
	Every change is recorded in the audit log, without names or tag IDs.
</p>

{#if data.erased}
	<p class="ok" role="status">Learner erased.</p>
{/if}

<h2>Add a learner</h2>
<form method="POST" action="?/add" use:enhance class="card row">
	<label>First name <input name="name" required maxlength="100" autocomplete="off" /></label>
	<label>Surname <input name="surname" required maxlength="100" autocomplete="off" /></label>
	<label>
		Grade
		<select name="grade" required>
			<option value="" disabled selected>Choose…</option>
			{#each GRADES as g (g)}
				<option value={g}>{g}</option>
			{/each}
		</select>
	</label>
	<label>Tag ID (optional) <input name="tagUid" autocomplete="off" /></label>
	<button class="primary" type="submit">Add</button>
	{#if form?.form === 'add' && form.error}
		<p class="error" role="status">{form.error}</p>
	{/if}
</form>

<h2>Learners ({data.people.length})</h2>
<form method="GET" class="card row">
	<label>Search <input name="q" value={data.q} /></label>
	<label>
		Show
		<select name="show" value={data.show}>
			<option value="active">Active</option>
			<option value="inactive">Inactive</option>
			<option value="all">All</option>
		</select>
	</label>
	<button type="submit">Search</button>
</form>

<div class="list">
	{#each data.people as p (p.id)}
		<a class="card person" class:inactive={!p.active} href={`/admin/people/${p.id}`}>
			<strong>{p.surname}, {p.name}</strong>
			<span class="muted">Grade {p.grade ?? '–'}</span>
			<span class="muted">Tag: {p.hasTag ? 'yes' : 'no'}</span>
			{#if !p.active}<span class="badge">Inactive</span>{/if}
		</a>
	{:else}
		<p class="muted">No learners found.</p>
	{/each}
</div>

<style>
	.list {
		display: grid;
		gap: 0.5rem;
		margin-top: 0.75rem;
	}
	.person {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem 1rem;
		align-items: center;
		color: inherit;
		text-decoration: none;
	}
	.person strong {
		flex: 1 1 12rem;
	}
	.inactive {
		opacity: 0.7;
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
