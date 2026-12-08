// Raw audio handling: 16 kHz mono 16-bit PCM, which both Sarvam and prosody.py use.

export const SAMPLE_RATE = 16000;

export interface AudioChunk {
  offset: number; // seconds from the start of the full audio
  samples: Int16Array;
}

/** Wraps PCM samples in a WAV header, so they can be uploaded as a .wav file. */
export function wavFromPcm(samples: Int16Array): Buffer {
  const dataBytes = samples.length * 2;
  const header = Buffer.alloc(44);

  header.write("RIFF", 0);
  header.writeUInt32LE(36 + dataBytes, 4);
  header.write("WAVE", 8);

  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16); // size of this section
  header.writeUInt16LE(1, 20); // format: PCM
  header.writeUInt16LE(1, 22); // channels: mono
  header.writeUInt32LE(SAMPLE_RATE, 24);
  header.writeUInt32LE(SAMPLE_RATE * 2, 28); // bytes per second
  header.writeUInt16LE(2, 32); // bytes per sample
  header.writeUInt16LE(16, 34); // bits per sample

  header.write("data", 36);
  header.writeUInt32LE(dataBytes, 40);

  const body = Buffer.from(samples.buffer, samples.byteOffset, dataBytes);
  return Buffer.concat([header, body]);
}

/**
 * Splits audio into pieces of at most `maxSeconds`. Each cut is placed at the quietest
 * moment in the last `searchSeconds` of the piece, so words aren't cut in half.
 */
export function splitAtPauses(samples: Int16Array, maxSeconds = 29, searchSeconds = 5): AudioChunk[] {
  const maxLength = maxSeconds * SAMPLE_RATE;
  const chunks: AudioChunk[] = [];

  let start = 0;
  while (start < samples.length) {
    let end = Math.min(samples.length, start + maxLength);
    const isLastChunk = end === samples.length;
    if (!isLastChunk) {
      end = quietestPoint(samples, start, end, searchSeconds);
    }
    chunks.push({ offset: start / SAMPLE_RATE, samples: samples.subarray(start, end) });
    start = end;
  }
  return chunks;
}

/** The middle of the quietest 100 ms window between `end - searchSeconds` and `end`. */
function quietestPoint(samples: Int16Array, start: number, end: number, searchSeconds: number): number {
  const windowLength = Math.round(0.1 * SAMPLE_RATE);
  const step = windowLength / 2;
  const searchFrom = end - searchSeconds * SAMPLE_RATE;

  let best = end;
  let bestEnergy = Infinity;
  for (let w = end - windowLength; w >= searchFrom && w > start; w -= step) {
    const energy = windowEnergy(samples, w, windowLength);
    if (energy < bestEnergy) {
      bestEnergy = energy;
      best = w + Math.floor(windowLength / 2);
    }
  }
  return best;
}

function windowEnergy(samples: Int16Array, from: number, length: number): number {
  let energy = 0;
  for (let i = from; i < from + length; i++) energy += samples[i] * samples[i];
  return energy;
}
