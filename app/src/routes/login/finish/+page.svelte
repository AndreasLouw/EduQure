<script lang="ts">
	import { onMount } from 'svelte';
	import { goto, invalidateAll } from '$app/navigation';
	import { page } from '$app/state';
	import { isSignInWithEmailLink, signInWithEmailLink } from 'firebase/auth';
	import { clientAuth, exchangeForSession, rememberEmail, recalledEmail } from '$lib/firebase-client';

	let needEmail = $state(false);
	let email = $state('');
	let busy = $state(true);
	let failure = $state<string | null>(null);

	function nextPath(): string {
		const next = page.url.searchParams.get('next') ?? '/';
		return next.startsWith('/') && !next.startsWith('//') ? next : '/';
	}

	async function complete(address: string) {
		busy = true;
		failure = null;
		try {
			const auth = await clientAuth();
			await signInWithEmailLink(auth, address, location.href);
			rememberEmail(null);
			await exchangeForSession(auth);
			await invalidateAll();
			await goto(nextPath(), { replaceState: true });
		} catch (e) {
			failure = e instanceof Error ? e.message : 'Sign-in failed';
			busy = false;
		}
	}

	onMount(async () => {
		const auth = await clientAuth();
		if (!isSignInWithEmailLink(auth, location.href)) {
			failure = 'This sign-in link is not valid. Request a new one.';
			busy = false;
			return;
		}
		const saved = recalledEmail();
		if (saved) await complete(saved);
		else {
			// Link opened on a different device or browser: confirm the address
			needEmail = true;
			busy = false;
		}
	});
</script>

<div class="finish">
	<h1>Finishing sign-in…</h1>
	{#if needEmail}
		<form
			class="card stack"
			onsubmit={(e) => {
				e.preventDefault();
				complete(email.trim());
			}}
		>
			<label>
				Confirm the email address the link was sent to
				<input type="email" bind:value={email} required autocomplete="email" />
			</label>
			<button class="primary" type="submit" disabled={busy || !email}>Sign in</button>
		</form>
	{/if}
	{#if failure}
		<p class="error" role="alert">{failure}</p>
		<p><a href="/login">Back to sign in</a></p>
	{/if}
</div>

<style>
	.finish {
		max-width: 420px;
		margin: 2rem auto 0;
	}
	.stack {
		display: grid;
		gap: 0.75rem;
	}
</style>
