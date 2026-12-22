export function dominantLogoColor(pixels) {
  const buckets = new Map();
  for (let index = 0; index < pixels.length; index += 4) {
    const [red, green, blue, alpha] = pixels.slice(index, index + 4);
    if (alpha < 128) continue;
    const max = Math.max(red, green, blue);
    const min = Math.min(red, green, blue);
    if (min > 240 && max - min < 20) continue;
    const key = [red, green, blue].map((value) => Math.floor(value / 32)).join(',');
    const bucket = buckets.get(key) || { red: 0, green: 0, blue: 0, count: 0, score: 0 };
    bucket.red += red;
    bucket.green += green;
    bucket.blue += blue;
    bucket.count += 1;
    bucket.score += 1 + (max - min) / 128;
    buckets.set(key, bucket);
  }
  const winner = [...buckets.values()].sort((a, b) => b.score - a.score)[0];
  if (!winner) return null;
  return `#${[winner.red, winner.green, winner.blue]
    .map((sum) => Math.round(sum / winner.count).toString(16).padStart(2, '0'))
    .join('')}`;
}
