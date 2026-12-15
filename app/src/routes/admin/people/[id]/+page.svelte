<script lang="ts">
	import { enhance } from '$app/forms';
	import { GRADES } from '$lib/grades';

	let { data, form } = $props();
</script>

<p><a href="/admin/people">&larr; All learners</a></p>

<!-- The component is reused when navigating between learners; key on the id so no state carries over -->
{#key data.person.id}
	<h1>{data.person.name} {data.person.surname}</h1>

	<h2>Details</h2>
	<form method="POST" action="?/update" use:enhance class="card row">
		<label>First name <input name="name" value={data.person.name} required maxlength="100" autocomplete="off" /></label>
		<label>Surname <input name="surname" value={data.person.surname} required maxlength="100" autocomplete="off" /></label>
		<label>
			Grade
			<select name="grade" value={data.person.grade} required>
				<option value="" disabled>Choose…</option>
				{#each GRADES as g (g)}
					<option value={g}>{g}</option>
				{/each}
			</select>
		</label>
		<label class="check"><input type="checkbox" name="active" checked={data.person.active} /> Active</label>
		<button class="primary" type="submit">Save</button>
		{#if form?.form === 'update'}
			<p class={form.error ? 'error' : 'ok'} role="status">{form.error ?? form.success}</p>
		{/if}
	</form>

	<h2>Tag</h2>
	<div class="card row">
		<p>
			Current tag:
			{#if data.person.tagUid}<code>{data.person.tagUid}</code>{:else}<span class="muted">none</span>{/if}
		</p>
		<form method="POST" action="?/tag" use:enhance class="row">
			<label>New tag ID <input name="tagUid" required autocomplete="off" /></label>
			<button type="submit">Assign tag</button>
		</form>
		{#if data.person.tagUid}
			<form method="POST" action="?/clearTag" use:enhance>
				<button type="submit">Clear tag</button>
			</form>
		{/if}
		{#if form?.form === 'tag'}
			{#if form.confirmMove}
				<form method="POST" action="?/tag" use:enhance class="row">
					<p class="error" role="status">
						This tag belongs to {form.confirmMove.holderName}. Move it to {data.person.name}
						{data.person.surname}?
					</p>
					<input type="hidden" name="tagUid" value={form.confirmMove.tagUid} />
					<input type="hidden" name="move" value="on" />
					<button class="danger" type="submit">Move tag</button>
				</form>
			{:else}
				<p class={form.error ? 'error' : 'ok'} role="status">{form.error ?? form.success}</p>
			{/if}
		{/if}
	</div>

	<h2>Groups</h2>
	<div class="card">
		{#each data.groups as g (g.id)}
			<p>
				<span class="badge">{g.type === 'choir' ? 'Choir' : 'Class'}</span>
				<a href={`/admin/groups/${g.id}`}>{g.name}</a> <span class="muted">{g.year}</span>
			</p>
		{:else}
			<p class="muted">Not in any group yet. Add learners from a group's page.</p>
		{/each}
		<p data-sveltekit-preload-data="off"><a href={`/reports/learners/${data.person.id}`}>Attendance history</a></p>
	</div>

	<h2>Erase</h2>
	<form method="POST" action="?/erase" use:enhance class="card row erase">
		<p>
			Erasing permanently removes this learner, their memberships, attendance and linked scans. It cannot
			be undone. The audit log keeps only the learner's ID and counts.
		</p>
		<label>Type ERASE to confirm <input name="confirm" autocomplete="off" /></label>
		<button class="danger" type="submit">Erase learner</button>
		{#if form?.form === 'erase' && form.error}
			<p class="error" role="status">{form.error}</p>
		{/if}
	</form>
{/key}

<style>
	.check {
		flex-direction: row;
		display: flex;
		align-items: center;
		gap: 0.4rem;
		min-height: 44px;
	}
	.check input {
		min-height: auto;
	}
	.badge {
		border: 1px solid var(--border);
		border-radius: 999px;
		padding: 0 0.5rem;
		font-size: 0.85rem;
	}
	.erase {
		border-color: var(--danger, #b00020);
	}
	p {
		flex: 1 1 100%;
		margin: 0;
	}
</style>
