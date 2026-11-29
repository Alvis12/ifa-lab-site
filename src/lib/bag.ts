/** A shuffle bag: every item once in random order, then a new shuffle; the first `keep` items come first, in order,
    on the first round only (a spot's own opening line). Never the same item twice in a row across rounds. */
export function bag<T>(items: T[], keep = 0): () => T | undefined {
  let order: number[] = [];
  let i = 0, round = 0, last = -1;
  const shuffle = (a: number[]) => { for (let j = a.length - 1; j > 0; j--) { const k = Math.floor(Math.random() * (j + 1)); [a[j], a[k]] = [a[k], a[j]]; } return a; };
  return () => {
    if (!items.length) return undefined;
    if (i >= order.length) {
      const all = items.map((_, j) => j);
      order = round === 0 && keep > 0 ? [...all.slice(0, keep), ...shuffle(all.slice(keep))] : shuffle(all);
      if (order.length > 1 && order[0] === last) [order[0], order[1]] = [order[1], order[0]];
      i = 0; round++;
    }
    last = order[i++];
    return items[last];
  };
}

/** n distinct random items, `first` drawn before `rest`. */
export function draw<T>(first: T[], rest: T[], n: number): T[] {
  const pick = (a: T[]) => { const b = [...a]; for (let j = b.length - 1; j > 0; j--) { const k = Math.floor(Math.random() * (j + 1)); [b[j], b[k]] = [b[k], b[j]]; } return b; };
  const out: T[] = [];
  for (const x of [...pick(first), ...pick(rest)]) { if (out.length >= n) break; if (!out.includes(x)) out.push(x); }
  return out;
}
