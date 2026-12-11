<script lang="ts">
	import { fmt } from '#lib/format.ts';
	import { SvelteSet } from 'svelte/reactivity';

	export interface Series {
		label: string;
		color: string;
		values: Record<string, number>;
	}

	let {
		series,
		days,
		mode,
		compact = false,
		partialLast = false
	}: {
		series: Series[];
		days: string[];
		mode: 'line' | 'bar';
		compact?: boolean;
		/** 最後の日がまだ終わっていない(最新の記録までの途中の値) */
		partialLast?: boolean;
	} = $props();

	// compact は一覧の各行に置く軸なしの小グラフ。行全体がリンクなのでホバー操作は持たせない
	// viewBox を実際の表示幅に合わせ、スマホ幅でも軸の文字や線の太さが縮まないようにする
	let width = $state(720);
	const W = $derived(width || 720);
	const H = $derived(compact ? 72 : 260);
	const PAD = $derived(compact ? { l: 4, r: 4, t: 6, b: 6 } : { l: 52, r: 12, t: 12, b: 26 });

	const hidden = new SvelteSet<string>();
	const visible = $derived(series.filter((s) => !hidden.has(s.label)));
	let scale = $state<'linear' | 'log'>('linear');

	function toggle(label: string) {
		if (hidden.has(label)) hidden.delete(label);
		else hidden.add(label);
	}

	// 棒グラフは両端の棒が軸ラベルに被らないよう、帯の中央に置く
	const xs = $derived(
		days.map((_, i) => {
			const inner = W - PAD.l - PAD.r;
			if (mode === 'bar') return PAD.l + ((i + 0.5) * inner) / days.length;
			return days.length === 1 ? PAD.l + inner / 2 : PAD.l + (i * inner) / (days.length - 1);
		})
	);

	// 小グラフは0始まりだと累計の増加が潰れて傾向が読めないため、最小値〜最大値に合わせる。
	// ただし数件の増減が行の高さいっぱいの山に見えないよう、縦の幅に下限を設ける
	const MIN_COMPACT_SPAN = 10;
	const range = $derived.by(() => {
		let lo = Infinity;
		let hi = 0;
		for (const s of visible)
			for (const d of days) {
				const v = s.values[d];
				if (v === undefined) continue;
				lo = Math.min(lo, v);
				hi = Math.max(hi, v);
			}
		if (!compact) return { lo: 0, hi: hi === 0 ? 1 : hi };
		if (lo === Infinity) return { lo: 0, hi: 1 };
		return { lo, hi: Math.max(hi, lo + MIN_COMPACT_SPAN) };
	});
	const mapY = (v: number) => (scale === 'log' && !compact ? Math.log10(Math.max(0, v) + 1) : v);
	const yLo = $derived(mapY(range.lo));
	const yHi = $derived(mapY(range.hi));
	const y = (v: number) => PAD.t + (1 - (mapY(v) - yLo) / (yHi - yLo || 1)) * (H - PAD.t - PAD.b);

	const ticks = $derived.by(() => {
		if (scale === 'linear') {
			return [...new Set([0, 0.25, 0.5, 0.75, 1].map((r) => Math.round(range.hi * r)))];
		}
		const candidates = [0];
		for (let p = 1; p < range.hi; p *= 10) candidates.push(p);
		candidates.push(range.hi);
		// ラベル同士が重ならないよう、前の目盛りと上端(最大値)の両方から一定以上離れるべき乗だけ残す
		const minGap = 18;
		const result = [0];
		const topY = y(range.hi);
		for (let i = 1; i < candidates.length - 1; i++) {
			const cy = y(candidates[i]);
			if (y(result.at(-1)!) - cy >= minGap && cy - topY >= minGap) {
				result.push(candidates[i]);
			}
		}
		if (range.hi > 0) result.push(range.hi);
		return result;
	});

	const coords = (s: Series) =>
		days.flatMap((d, i) => (s.values[d] === undefined ? [] : [{ i, x: xs[i], y: y(s.values[d]) }]));
	const join = (cs: { x: number; y: number }[]) => cs.map((c) => `${c.x},${c.y}`).join(' ');
	const lastIndex = $derived(days.length - 1);

	let hover = $state<number | null>(null);

	function onMove(e: PointerEvent) {
		const rect = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
		const px = ((e.clientX - rect.left) / rect.width) * W;
		let best = 0;
		for (let i = 1; i < xs.length; i++) {
			if (Math.abs(xs[i] - px) < Math.abs(xs[best] - px)) best = i;
		}
		hover = best;
	}

	// タッチでは指を離すと pointerleave が来るため、表示はグラフの外をタップするまで残す
	function onLeave(e: PointerEvent) {
		if (e.pointerType === 'mouse') hover = null;
	}

	let root = $state<HTMLDivElement>();
	function onWindowPointer(e: PointerEvent) {
		if (hover !== null && root && !root.contains(e.target as Node)) hover = null;
	}

	// 端の点ではツールチップが画面外にはみ出さないよう、寄せる向きを変える
	const tipShift = (x: number) => (x < W * 0.25 ? '0%' : x > W * 0.75 ? '-100%' : '-50%');
</script>

<svelte:window onpointerdown={compact ? undefined : onWindowPointer} />

<div class="chart" bind:this={root} bind:clientWidth={width}>
	{#if !compact}
		<div class="controls">
			<div class="scale" role="group" aria-label="Y-axis scale">
				<button type="button" aria-pressed={scale === 'linear'} onclick={() => (scale = 'linear')}>Linear</button>
				<button type="button" aria-pressed={scale === 'log'} onclick={() => (scale = 'log')}>Log</button>
			</div>
		</div>
	{/if}

	<div class="plot">
		<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
		<svg
			viewBox="0 0 {W} {H}"
			width={W}
			height={H}
			role="img"
			onpointermove={compact ? undefined : onMove}
			onpointerdown={compact ? undefined : onMove}
			onpointerleave={compact ? undefined : onLeave}
		>
			{#if !compact}
				{#each ticks as tick (tick)}
					<line x1={PAD.l} x2={W - PAD.r} y1={y(tick)} y2={y(tick)} class="grid" />
					<text x={PAD.l - 8} y={y(tick) + 4} class="axis" text-anchor="end">{fmt(tick)}</text>
				{/each}
				<text x={PAD.l} y={H - 6} class="axis">{days[0]}</text>
				<text x={W - PAD.r} y={H - 6} class="axis" text-anchor="end">{days.at(-1)}</text>
			{/if}

			{#each visible as s (s.label)}
				{#if mode === 'line'}
					{@const cs = coords(s)}
					{@const split = partialLast && cs.at(-1)?.i === lastIndex}
					<polyline points={join(split ? cs.slice(0, -1) : cs)} fill="none" stroke={s.color} stroke-width="2" stroke-linejoin="round" />
					{#if split}
						<polyline points={join(cs.slice(-2))} fill="none" stroke={s.color} stroke-width="2" stroke-dasharray="4 4" />
					{/if}
					{#if !compact && days.length <= 40}
						{#each cs as c (c.i)}
							<circle cx={c.x} cy={c.y} r="2.5" fill={s.color} />
						{/each}
					{/if}
				{:else}
					{#each days as d, i (d)}
						{#if s.values[d] !== undefined}
							{@const bw = Math.max(2, ((W - PAD.l - PAD.r) / days.length) * 0.6)}
							<rect x={xs[i] - bw / 2} y={y(s.values[d])} width={bw} height={y(0) - y(s.values[d])} fill={s.color} rx="2" />
						{/if}
					{/each}
				{/if}
			{/each}

			{#if hover !== null}
				<line x1={xs[hover]} x2={xs[hover]} y1={PAD.t} y2={H - PAD.b} class="cursor" />
			{/if}
		</svg>

		{#if hover !== null}
			<div class="tip" style:left="{(xs[hover] / W) * 100}%" style:transform="translateX({tipShift(xs[hover])})">
				<div class="tip-day">
					{days[hover]}{#if partialLast && hover === lastIndex}&nbsp;· so far{/if}
				</div>
				{#each visible as s (s.label)}
					{#if s.values[days[hover]] !== undefined}
						<div><span class="dot" style:background={s.color}></span>{s.label} {fmt(s.values[days[hover]])}</div>
					{/if}
				{/each}
			</div>
		{/if}
	</div>

	{#if !compact && series.length > 1}
		<ul class="legend">
			{#each series as s (s.label)}
				<li>
					<button type="button" aria-pressed={!hidden.has(s.label)} onclick={() => toggle(s.label)}>
						<span class="dot" style:background={s.color}></span>{s.label}
					</button>
				</li>
			{/each}
		</ul>
	{/if}
</div>

<style>
	.plot {
		position: relative;
	}
	.controls {
		display: flex;
		justify-content: flex-end;
		margin-bottom: 8px;
	}
	.scale {
		display: inline-flex;
		background: var(--card);
		border: 1px solid var(--line);
		border-radius: 8px;
		padding: 2px;
	}
	.scale button {
		background: none;
		border: 0;
		border-radius: 6px;
		padding: 3px 10px;
		color: var(--muted);
		font: inherit;
		font-size: 12px;
		cursor: pointer;
	}
	.scale button:hover {
		color: var(--fg);
	}
	.scale button[aria-pressed='true'] {
		background: var(--line);
		color: var(--fg);
	}
	.scale button:focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: 2px;
	}
	svg {
		display: block;
		width: 100%;
		height: auto;
	}
	.grid {
		stroke: var(--line);
		stroke-width: 1;
	}
	.cursor {
		stroke: var(--muted);
		stroke-width: 1;
		stroke-dasharray: 3 3;
	}
	.axis {
		fill: var(--muted);
		font-size: 11px;
	}
	.tip {
		position: absolute;
		top: 8px;
		background: var(--card);
		border: 1px solid var(--line);
		border-radius: 8px;
		padding: 8px 10px;
		font-size: 12px;
		pointer-events: none;
		white-space: nowrap;
	}
	.tip-day {
		color: var(--muted);
		margin-bottom: 4px;
	}
	.dot {
		display: inline-block;
		width: 8px;
		height: 8px;
		border-radius: 50%;
		margin-right: 6px;
	}
	.legend {
		display: flex;
		flex-wrap: wrap;
		gap: 4px;
		list-style: none;
		padding: 0;
		margin: 12px 0 0;
	}
	.legend button {
		display: inline-flex;
		align-items: center;
		background: none;
		border: 0;
		border-radius: 6px;
		padding: 4px 8px;
		color: var(--muted);
		font: inherit;
		font-size: 13px;
		cursor: pointer;
	}
	.legend button:hover {
		background: var(--line);
	}
	.legend button:focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: 2px;
	}
	.legend button[aria-pressed='false'] {
		opacity: 0.45;
		text-decoration: line-through;
	}
</style>
