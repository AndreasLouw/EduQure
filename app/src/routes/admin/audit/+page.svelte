<script lang="ts">
	let { data } = $props();

	const sast = new Intl.DateTimeFormat('en-ZA', {
		timeZone: 'Africa/Johannesburg',
		dateStyle: 'medium',
		timeStyle: 'medium'
	});
</script>

<h1>Audit log</h1>

<div class="card status" class:bad={!data.chain.ok}>
	{#if data.chain.ok}
		<strong class="ok">Chain intact</strong>
		<span class="muted">{data.chain.rows} entries verified. Latest hash <code>{data.chain.headHash?.slice(0, 16) ?? '-'}…</code></span>
	{:else}
		<strong class="error">Chain broken at entry #{data.chain.brokenAtId}</strong>
		<span>{data.chain.reason}. The log may have been tampered with; report this as a possible security incident.</span>
	{/if}
</div>

<form method="GET" class="card row filters">
	<label>Who <input name="actor" value={data.filter.actor ?? ''} placeholder="email" /></label>
	<label>Action <input name="action" value={data.filter.action ?? ''} placeholder="e.g. teacher." /></label>
	<label>Record <input name="entity" value={data.filter.entityId ?? ''} placeholder="id or email" /></label>
	<label>From <input type="date" name="from" value={data.filter.from ?? ''} /></label>
	<label>To <input type="date" name="to" value={data.filter.to ?? ''} /></label>
	<button type="submit">Filter</button>
	<a class="button" href="/admin/audit">Clear</a>
</form>

<p class="muted">Showing the latest {data.rows.length} matching entries (times in SAST).</p>

<div class="table-wrap">
	<table>
		<thead>
			<tr><th>#</th><th>When</th><th>Who</th><th>Action</th><th>Record</th><th>Changes</th></tr>
		</thead>
		<tbody>
			{#each data.rows as r (r.id)}
				<tr>
					<td>{r.id}</td>
					<td>{sast.format(new Date(r.at))}</td>
					<td><span class="muted">{r.actorType}</span><br />{r.actorId}</td>
					<td><code>{r.action}</code></td>
					<td>{r.entityType ?? ''}<br /><span class="muted">{r.entityId ?? ''}</span></td>
					<td><code>{r.changes ?? ''}</code></td>
				</tr>
			{:else}
				<tr><td colspan="6" class="muted">No entries match.</td></tr>
			{/each}
		</tbody>
	</table>
</div>

<style>
	.status {
		display: grid;
		gap: 0.25rem;
		margin-bottom: 1rem;
	}
	.status.bad {
		border-color: var(--danger);
	}
	.filters {
		margin-bottom: 0.75rem;
	}
	.filters label {
		flex: 1 1 140px;
	}
	.button {
		text-decoration: none;
		display: inline-flex;
		align-items: center;
	}
</style>
