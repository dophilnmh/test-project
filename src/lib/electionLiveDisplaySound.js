export const LIVE_BEEP_INTERVAL_MS = 60_000;

export function startLiveDisplaySound(audio, getEndAt, getNow, onStatus) {
  let active = true;
  const updateStatus = () => {
    if (active) onStatus(audio.state === 'running' ? 'enabled' : 'blocked');
  };
  audio.onstatechange = updateStatus;
  updateStatus();

  const timer = setInterval(() => {
    const endAt = getEndAt();
    const end = endAt ? new Date(endAt).getTime() : NaN;
    if (!active || audio.state !== 'running' || (Number.isFinite(end) && getNow() >= end)) return;
    try {
      const oscillator = audio.createOscillator();
      const gain = audio.createGain();
      const start = audio.currentTime;
      oscillator.type = 'sine';
      oscillator.frequency.setValueAtTime(523.25, start);
      gain.gain.setValueAtTime(0, start);
      gain.gain.linearRampToValueAtTime(0.025, start + 0.02);
      gain.gain.linearRampToValueAtTime(0, start + 0.18);
      oscillator.connect(gain);
      gain.connect(audio.destination);
      oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
      oscillator.start(start);
      oscillator.stop(start + 0.18);
    } catch (error) {
      console.error('Unable to play the live display sound:', error);
      onStatus('unavailable');
      clearInterval(timer);
    }
  }, LIVE_BEEP_INTERVAL_MS);

  return {
    async enable() {
      try {
        await audio.resume();
        updateStatus();
      } catch (error) {
        console.error('Unable to enable live display sound:', error);
        if (active) onStatus('unavailable');
      }
    },
    async stop() {
      active = false;
      clearInterval(timer);
      audio.onstatechange = null;
      await audio.close();
    },
  };
}
