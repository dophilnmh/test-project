export const LIVE_BEEP_INTERVAL_MS = 60_000;

export function startLiveDisplaySound(audio, getEndAt, getNow, onStatus) {
  let active = true;
  let playing = false;

  async function play() {
    const endAt = getEndAt();
    const end = endAt ? new Date(endAt).getTime() : NaN;
    if (!active || playing || (Number.isFinite(end) && getNow() >= end)) return;
    playing = true;
    try {
      audio.currentTime = 0;
      await audio.play();
      if (active) onStatus('enabled');
      else audio.pause();
    } catch (error) {
      if (active) {
        console.error('Unable to play the live display sound:', error);
        onStatus(error.name === 'NotAllowedError' ? 'blocked' : 'unavailable');
      }
    } finally {
      playing = false;
    }
  }

  const timer = setInterval(play, LIVE_BEEP_INTERVAL_MS);
  return {
    enable: play,
    stop() {
      active = false;
      clearInterval(timer);
      audio.pause();
      audio.currentTime = 0;
    },
  };
}
