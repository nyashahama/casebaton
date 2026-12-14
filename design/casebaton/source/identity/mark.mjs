// Seconds on the film timeline. The transfer runs along the local x axis,
// inside the same -30 degree rotation as the stationery artwork.
export const duration = 0.96;
const cubic = (t, start, end) => {
  const k = Math.min(1, Math.max(0, (t - start) / (end - start)));
  return k * k * (3 - 2 * k);
};
export function markAt(seconds, reducedMotion = false) {
  const t = reducedMotion ? duration : seconds;
  const x = -24 + 24 * cubic(t, 0.15, 0.8);
  return {
    sender: { x: x - 17 * (1 - cubic(t, 0, 0.58)), opacity: cubic(t, 0, 0.26) },
    baton: { x, opacity: cubic(t, 0.11, 0.35) },
    receiver: { x: 33 * (1 - cubic(t, 0.21, duration)), opacity: cubic(t, 0.27, 0.64) },
  };
}

export const paths = { sender: 'M66 19H42Q10 19 10 51', receiver: 'M34 81H58Q90 81 90 49' };
