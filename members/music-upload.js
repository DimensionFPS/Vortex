(() => {
  const MAX_BYTES = 30000000;

  async function checkFile(file) {
    if (!file || !/\.mp3$/i.test(file.name) || file.size < 4 || file.size > MAX_BYTES) {
      throw new Error('Choose one MP3 file up to 30 MB.');
    }
    const header = new Uint8Array(await file.slice(0, 10).arrayBuffer());
    let offset = 0;
    if (header.length === 10 && header[0] === 73 && header[1] === 68 && header[2] === 51) {
      offset = 10 + header.slice(6).reduce((size, byte) => size * 128 + (byte & 127), 0);
      if (header[3] === 4 && header[5] & 16) offset += 10;
    }
    const data = new Uint8Array(await file.slice(offset, offset + 4096).arrayBuffer());
    for (let i = 0; i + 3 < data.length; i++) {
      const version = (data[i + 1] >> 3) & 3;
      const layer = (data[i + 1] >> 1) & 3;
      const bitrate = data[i + 2] >> 4;
      const sampleRate = (data[i + 2] >> 2) & 3;
      if (data[i] === 255 && (data[i + 1] & 224) === 224 && version !== 1 && layer === 1 &&
          bitrate > 0 && bitrate < 15 && sampleRate !== 3) return;
    }
    throw new Error('This file does not appear to contain MP3 audio.');
  }

  async function convert(file) {
    if (!/\.(wav|m4a|mp4|webm)$/i.test(file.name) || !file.size || file.size > 60000000) {
      throw new Error('Choose a WAV, M4A, MP4 or WebM file up to 60 MB.');
    }
    // Check duration before allocating the decoded PCM buffer.
    const source = document.createElement('audio');
    const url = URL.createObjectURL(file);
    const unsupported = new Error('Could not read this audio. Try a WAV or MP3 file.');
    try {
      await new Promise((resolve, reject) => {
        source.onloadedmetadata = resolve;
        source.onerror = () => reject(unsupported);
        source.preload = 'metadata';
        source.src = url;
      });
      if (!(source.duration > 0 && source.duration <= 600)) throw new Error('Choose a clip up to 10 minutes long.');
    } finally {
      source.onerror = source.onloadedmetadata = null;
      source.removeAttribute('src');
      source.load();
      URL.revokeObjectURL(url);
    }
    const decoder = new OfflineAudioContext(2, 1, 44100);
    const decoded = await decoder.decodeAudioData(await file.arrayBuffer()).catch(() => { throw unsupported; });
    if (decoded.duration > 600 || decoded.numberOfChannels > 2) throw new Error('Choose mono or stereo audio up to 10 minutes.');
    const channels = Array.from({ length:decoded.numberOfChannels }, (_, i) => decoded.getChannelData(i));
    const worker = new Worker('/members/encode-mp3.js');
    try {
      const audio = await new Promise((resolve, reject) => {
        worker.onmessage = event => resolve(event.data);
        worker.onerror = () => reject(new Error('MP3 encoding failed. Try a shorter file or choose an MP3.'));
        worker.postMessage(channels, channels.map(channel => channel.buffer));
      });
      const result = new File([audio], file.name.replace(/\.[^.]+$/, '.mp3'), { type:'audio/mpeg' });
      await checkFile(result);
      return result;
    } finally {
      worker.terminate();
    }
  }

  async function upload(client,file,progress,member) {
    await checkFile(file);
    return window.vortexMedia.upload(client,'track',file,progress,member);
  }

  window.dimensionMusicUpload = { checkFile, convert, upload };
})();
