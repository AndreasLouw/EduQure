<script lang="ts">
	import '../app.css';
	import favicon from '$lib/assets/favicon.svg';
	import { goto, invalidateAll } from '$app/navigation';

	let { data, children } = $props();

	async function signOut() {
		await fetch('/api/auth/session', { method: 'DELETE' });
		await invalidateAll();
		await goto('/login');
	}
</script>

<svelte:head>
	<link rel="icon" href={favicon} />
	<title>EduQure</title>
</svelte:head>

{#if data.user}
	<header>
		<nav>
			<a class="brand" href="/">EduQure</a>
			<a href="/register">Register</a>
			<a href="/reports">Reports</a>
			{#if data.user.role === 'admin'}
				<a href="/admin/people">People</a>
				<a href="/admin/groups">Groups</a>
				<a href="/admin/teachers">Teachers</a>
				<a href="/admin/devices">Devices</a>
				<a href="/admin/audit">Audit log</a>
			{/if}
		</nav>
		<div class="who">
			<span class="muted">{data.user.displayName ?? data.user.email}</span>
			<button onclick={signOut}>Sign out</button>
		</div>
	</header>
{/if}

<main>
	{@render children()}
</main>

<style>
	header {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		align-items: center;
		gap: 0.5rem 1rem;
		padding: 0.5rem 16px;
		background: var(--surface);
		border-bottom: 1px solid var(--border);
	}
	nav {
		display: flex;
		flex-wrap: wrap;
		gap: 1rem;
		align-items: center;
	}
	.brand {
		font-weight: 700;
		color: var(--text);
		text-decoration: none;
	}
	.who {
		display: flex;
		gap: 0.75rem;
		align-items: center;
		min-width: 0;
	}
	.who span {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	main {
		max-width: 1000px;
		margin: 0 auto;
		padding: 1.25rem 16px 3rem;
	}
</style>
