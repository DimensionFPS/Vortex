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

  async function upload(client,file,progress,member) {
    await checkFile(file);
    return window.vortexMedia.upload(client,'track',file,progress,member);
  }

  window.dimensionMusicUpload = { checkFile, upload };
})();
