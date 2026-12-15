<script lang="ts">
	import { MARK_LABEL, historyStatusLabel, homeworkLabel } from '$lib/reports';

	let { data } = $props();
</script>

<!-- Loading this page is audited, so no link here may be preloaded on hover or touch. -->
<div data-sveltekit-preload-data="off">
	<h1>{data.person.name} {data.person.surname}</h1>
	<p class="muted">
		{#if data.person.grade !== null}Grade {data.person.grade} · {/if}Attendance {data.year}
	</p>

	{#if data.years.length > 0}
		<nav aria-label="Year" class="actions">
			{#each data.years as y (y)}
				<a href={`?year=${y}`} aria-current={y === data.year ? 'page' : undefined}>{y}</a>
			{/each}
		</nav>
	{/if}
	<p class="actions">
		<a href={`/reports/learners/${data.person.id}/history.csv?year=${data.year}`} download>Download CSV</a>
		<a href="/reports">Back to reports</a>
	</p>

	{#each data.groups as g (g.id)}
		<div class="card group">
			<span class="badge">{g.type === 'choir' ? 'Choir' : 'Class'}</span>
			<strong>{g.name}</strong>
			{#if !g.member}<span class="muted">Former member</span>{/if}
			<span>Present {g.present} · Excused {g.excused} · Absent {g.absent} · {g.pct}</span>
			{#if g.homework}
				<span>Homework {g.homework.done}/{g.homework.checked} ({g.homework.pct})</span>
			{/if}
		</div>
	{/each}

	{#if data.rows.length === 0}
		<p class="muted">No attendance recorded for {data.year}.</p>
	{:else}
		<div class="table-wrap">
			<table>
				<thead>
					<tr>
						<th scope="col" class="date">Date</th>
						<th scope="col">Group</th>
						<th scope="col">Status</th>
						<th scope="col">Time in</th>
						<th scope="col">Homework</th>
					</tr>
				</thead>
				<tbody>
					{#each data.rows as r (r.date + r.groupId)}
						<tr>
							<th scope="row" class="date">{r.date}</th>
							<td>{r.groupName}</td>
							<td title={MARK_LABEL[r.mark]}>{historyStatusLabel(r.status)}</td>
							<td>{r.timeIn ?? '—'}</td>
							<td>{homeworkLabel(r.groupType, r.homeworkDone)}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	{/if}
</div>

<style>
	.actions {
		display: flex;
		gap: 1rem;
	}
	.group {
		display: flex;
		flex-wrap: wrap;
		gap: 0.25rem 1rem;
		align-items: center;
		margin-bottom: 0.5rem;
	}
	.badge {
		font-size: 0.75rem;
		border: 1px solid var(--border);
		border-radius: 999px;
		padding: 0.1rem 0.6rem;
		color: var(--muted);
	}
	.date {
		position: sticky;
		left: 0;
		background: var(--surface);
		white-space: nowrap;
	}
	td {
		white-space: nowrap;
	}
</style>
