let audioContext = null;
let oscillator = null;
let gainNode = null;
let pulseTimer = null;
let unlocked = false;

function getContext() {
  if (!audioContext) {
    audioContext = new AudioContext();
  }
  return audioContext;
}

export async function unlockAudio() {
  const context = getContext();
  if (context.state === "suspended") {
    await context.resume();
  }
  unlocked = true;
  return unlocked;
}

export function isAudioUnlocked() {
  return unlocked;
}

export function startWarningSound() {
  if (!unlocked) {
    return false;
  }

  stopWarningSound();

  const context = getContext();
  oscillator = context.createOscillator();
  gainNode = context.createGain();

  oscillator.type = "square";
  oscillator.frequency.value = 880;
  gainNode.gain.value = 0.08;

  oscillator.connect(gainNode);
  gainNode.connect(context.destination);
  oscillator.start();

  let high = true;
  pulseTimer = setInterval(() => {
    if (!oscillator) {
      return;
    }
    high = !high;
    oscillator.frequency.setValueAtTime(high ? 880 : 620, context.currentTime);
  }, 350);

  return true;
}

export function stopWarningSound() {
  if (pulseTimer) {
    clearInterval(pulseTimer);
    pulseTimer = null;
  }

  if (oscillator) {
    try {
      oscillator.stop();
    } catch {
      oscillator.disconnect();
    }
    oscillator.disconnect();
    oscillator = null;
  }

  if (gainNode) {
    gainNode.disconnect();
    gainNode = null;
  }
}
