importScripts('lamejs-1.2.7.js');

onmessage = ({ data: channels }) => {
  const encoder = new lamejs.Mp3Encoder(channels.length, 44100, 160);
  const size = 1152 * 10;
  const pcm = channels.map(() => new Int16Array(size));
  const chunks = [];
  for (let offset = 0; offset < channels[0].length; offset += size) {
    const length = Math.min(size, channels[0].length - offset);
    for (let c = 0; c < channels.length; c++) {
      for (let i = 0; i < length; i++) {
        const sample = channels[c][offset + i];
        pcm[c][i] = Math.max(-32768, Math.min(32767, sample * 32768));
      }
    }
    chunks.push(encoder.encodeBuffer(...pcm.map(buffer => buffer.subarray(0, length))));
  }
  chunks.push(encoder.flush());
  postMessage(new Blob(chunks, { type:'audio/mpeg' }));
};
