<script lang="ts">
	import { enhance } from '$app/forms';
	import { GRADES } from '$lib/grades';
	import { WEEKDAYS, weekdayName } from '$lib/weekdays';

	let { data, form } = $props();

	// Local to the {#key} block below, so it resets when another group is opened
	let gradeFilter = $state('all');
	let formEl: HTMLFormElement | undefined = $state();

	const shown = $derived(
		data.candidates.filter((c) => gradeFilter === 'all' || String(c.grade) === gradeFilter)
	);

	function selectAllShown() {
		formEl?.querySelectorAll<HTMLInputElement>('input[name="personId"]').forEach((i) => (i.checked = true));
	}
</script>

<p><a href="/admin/groups">&larr; All groups</a></p>

<!-- The component is reused when navigating between groups; key on the id so no state carries over -->
{#key data.group.id}
	<h1>{data.group.name}</h1>
	<p class="muted">{data.group.type === 'choir' ? 'Choir' : 'Class'}, {data.group.year}</p>

	<form method="POST" action="?/rename" use:enhance class="card row">
		<label>Name <input name="name" value={data.group.name} required maxlength="100" autocomplete="off" /></label>
		<button type="submit">Rename</button>
		{#if form?.form === 'rename'}
			<p class={form.error ? 'error' : 'ok'} role="status">{form.error ?? form.success}</p>
		{/if}
	</form>

	<h2>Members ({data.members.length})</h2>
	{#if form?.form === 'members'}
		<p class={form.error ? 'error' : 'ok'} role="status">{form.error ?? form.success}</p>
	{/if}
	<div class="list">
		{#each data.members as m (m.id)}
			<div class="card item" class:inactive={!m.active}>
				<a href={`/admin/people/${m.id}`}><strong>{m.surname}, {m.name}</strong></a>
				<span class="muted">Grade {m.grade ?? '–'}</span>
				{#if !m.active}<span class="badge">Inactive</span>{/if}
				<form method="POST" action="?/removeMember" use:enhance>
					<input type="hidden" name="personId" value={m.id} />
					<button type="submit">Remove</button>
				</form>
			</div>
		{:else}
			<p class="muted">No members yet.</p>
		{/each}
	</div>

	<h3>Add learners</h3>
	{#if data.candidates.length === 0}
		<p class="muted">No active learners to add. Add learners under <a href="/admin/people">People</a>.</p>
	{:else}
		<form method="POST" action="?/addMembers" use:enhance bind:this={formEl} class="card">
			<label>
				Grade
				<select bind:value={gradeFilter}>
					<option value="all">All</option>
					{#each GRADES as g (g)}
						<option value={String(g)}>{g}</option>
					{/each}
				</select>
			</label>
			<div class="picks">
				{#each shown as c (c.id)}
					<label class="check">
						<input type="checkbox" name="personId" value={c.id} />
						{c.surname}, {c.name} <span class="muted">(grade {c.grade ?? '–'})</span>
					</label>
				{:else}
					<p class="muted">No learners in this grade.</p>
				{/each}
			</div>
			<div class="row">
				<button type="button" onclick={selectAllShown}>Select all shown</button>
				<button class="primary" type="submit">Add selected</button>
			</div>
		</form>
	{/if}

	<h2>Teachers</h2>
	<div class="list">
		{#each data.teachers as t (t.email)}
			<div class="card item">
				<strong>{t.displayName ?? t.email}</strong>
				<span class="muted">{t.email}</span>
				{#if !t.active}<span class="badge">Inactive</span>{/if}
				<form method="POST" action="?/removeTeacher" use:enhance>
					<input type="hidden" name="email" value={t.email} />
					<button type="submit">Remove</button>
				</form>
			</div>
		{:else}
			<p class="muted">No teachers assigned.</p>
		{/each}
	</div>
	{#if data.teacherOptions.length === 0}
		<p class="muted">No other active teachers. Add teachers under <a href="/admin/teachers">Teachers</a>.</p>
	{:else}
		<form method="POST" action="?/addTeacher" use:enhance class="card row">
			<label>
				Teacher
				<select name="email" required>
					{#each data.teacherOptions as t (t.email)}
						<option value={t.email}>{t.displayName ?? t.email}</option>
					{/each}
				</select>
			</label>
			<button type="submit">Assign</button>
		</form>
	{/if}
	{#if form?.form === 'teachers'}
		<p class={form.error ? 'error' : 'ok'} role="status">{form.error ?? form.success}</p>
	{/if}

	<h2>Weekly schedule</h2>
	<div class="list">
		{#each data.schedules as s (s.id)}
			<div class="card item">
				<strong>{weekdayName(s.weekday)}</strong>
				<span>{s.startsAt}–{s.endsAt}</span>
				<form method="POST" action="?/removeSchedule" use:enhance>
					<input type="hidden" name="scheduleId" value={s.id} />
					<button type="submit">Remove</button>
				</form>
			</div>
		{:else}
			<p class="muted">No schedule yet.</p>
		{/each}
	</div>
	<form method="POST" action="?/addSchedule" use:enhance class="card row">
		<label>
			Day
			<select name="weekday" required>
				{#each WEEKDAYS as w (w)}
					<option value={w}>{weekdayName(w)}</option>
				{/each}
			</select>
		</label>
		<label>Starts <input type="time" name="startsAt" required /></label>
		<label>Ends <input type="time" name="endsAt" required /></label>
		<button type="submit">Add</button>
		<p class="muted">Changing a schedule does not change sessions already held.</p>
		{#if form?.form === 'schedules'}
			<p class={form.error ? 'error' : 'ok'} role="status">{form.error ?? form.success}</p>
		{/if}
	</form>
{/key}

<style>
	.list {
		display: grid;
		gap: 0.5rem;
		margin: 0.5rem 0;
	}
	.item {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem 1rem;
		align-items: center;
	}
	.item strong {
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
	.picks {
		display: grid;
		gap: 0.25rem;
		max-height: 20rem;
		overflow-y: auto;
		margin: 0.75rem 0;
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
	p {
		margin: 0.5rem 0;
	}
</style>
