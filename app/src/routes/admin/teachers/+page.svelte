<script lang="ts">
	import { enhance } from '$app/forms';

	let { data, form } = $props();
</script>

<h1>Teachers</h1>
<p class="muted">
	Only people on this list can sign in. Deactivate someone to lock them out immediately; every change
	is recorded in the audit log.
</p>

<h2>Add a teacher</h2>
<form method="POST" action="?/add" use:enhance class="card row">
	<label>Email <input name="email" type="email" required /></label>
	<label>Name (optional) <input name="displayName" /></label>
	<label>
		Role
		<select name="role">
			<option value="teacher">Teacher</option>
			<option value="admin">Admin</option>
		</select>
	</label>
	<button class="primary" type="submit">Add</button>
	{#if form?.form === 'add'}
		<p class={form.error ? 'error' : 'ok'} role="status">{form.error ?? form.success}</p>
	{/if}
</form>

<h2>Everyone with access ({data.teachers.length})</h2>
<div class="list">
	{#each data.teachers as t (t.email)}
		<form method="POST" action="?/update" use:enhance class="card row" class:inactive={!t.active}>
			<input type="hidden" name="email" value={t.email} />
			<div class="email"><strong>{t.email}</strong></div>
			<label>Name <input name="displayName" value={t.displayName ?? ''} /></label>
			<label>
				Role
				<select name="role" value={t.role}>
					<option value="teacher">Teacher</option>
					<option value="admin">Admin</option>
				</select>
			</label>
			<label class="check"><input type="checkbox" name="active" checked={t.active} /> Active</label>
			<button type="submit">Save</button>
			{#if form?.form === t.email}
				<p class={form.error ? 'error' : 'ok'} role="status">{form.error ?? form.success}</p>
			{/if}
		</form>
	{/each}
</div>

<style>
	.list {
		display: grid;
		gap: 0.75rem;
	}
	.email {
		flex: 1 1 100%;
		overflow-wrap: anywhere;
	}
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
	.inactive {
		opacity: 0.7;
	}
	p {
		flex: 1 1 100%;
		margin: 0;
	}
</style>
