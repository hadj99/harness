"use client";
import type { Attachment } from "./types";

function toJpeg(source: CanvasImageSource, w: number, h: number, max = 1024): string {
  const k = Math.min(1, max / Math.max(w, h));
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w * k));
  c.height = Math.max(1, Math.round(h * k));
  c.getContext("2d")!.drawImage(source, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", 0.82);
}

async function pdfText(file: File) {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  const doc = await task.promise;
  let out = "";
  for (let i = 1; i <= Math.min(doc.numPages, 60) && out.length < 60000; i++) {
    const content = await (await doc.getPage(i)).getTextContent();
    out += content.items.map((x) => ("str" in x ? x.str : "")).join(" ") + "\n";
  }
  await task.destroy();
  if (!out.trim()) throw new Error("This PDF has no selectable text (it is probably a scan).");
  return out;
}

async function videoFrames(file: File) {
  const v = document.createElement("video");
  v.muted = true;
  v.playsInline = true;
  v.preload = "auto";
  v.src = URL.createObjectURL(file);
  const wait = (ev: string) =>
    new Promise((res, rej) => {
      v.addEventListener(ev, res, { once: true });
      v.addEventListener("error", () => rej(new Error("Cannot read this video")), { once: true });
    });
  await wait("loadeddata");
  const frames: string[] = [];
  for (let i = 0; i < 4; i++) {
    const seeked = wait("seeked");
    v.currentTime = (v.duration * (i + 0.5)) / 4;
    await seeked;
    frames.push(toJpeg(v, v.videoWidth, v.videoHeight, 640));
  }
  URL.revokeObjectURL(v.src);
  return { frames, seconds: Math.round(v.duration) };
}

async function wav(file: File) {
  const ctx = new AudioContext();
  const audio = await ctx.decodeAudioData(await file.arrayBuffer());
  await ctx.close();
  const rate = 16000;
  const off = new OfflineAudioContext(1, Math.ceil(Math.min(audio.duration, 120) * rate), rate);
  const src = off.createBufferSource();
  src.buffer = audio;
  src.connect(off.destination);
  src.start();
  const pcm = (await off.startRendering()).getChannelData(0);
  const view = new DataView(new ArrayBuffer(44 + pcm.length * 2));
  const tag = (o: number, s: string) => [...s].forEach((c, i) => view.setUint8(o + i, c.charCodeAt(0)));
  tag(0, "RIFF");
  view.setUint32(4, 36 + pcm.length * 2, true);
  tag(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  tag(36, "data");
  view.setUint32(40, pcm.length * 2, true);
  pcm.forEach((x, i) => view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, x)) * 32767, true));
  const bytes = new Uint8Array(view.buffer);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

export async function readAttachment(file: File): Promise<Attachment> {
  const name = file.name;
  if (file.type.startsWith("image/")) {
    const bmp = await createImageBitmap(file);
    return { name, kind: "image", images: [toJpeg(bmp, bmp.width, bmp.height)] };
  }
  if (file.type.startsWith("video/")) {
    const { frames, seconds } = await videoFrames(file);
    return { name, kind: "video", images: frames, text: `(Video, ${seconds}s. ${frames.length} still frames are attached.)` };
  }
  if (file.type.startsWith("audio/")) return { name, kind: "audio", audio: await wav(file) };
  if (file.type === "application/pdf" || /\.pdf$/i.test(name)) return { name, kind: "text", text: await pdfText(file) };
  const text = await file.slice(0, 120_000).text();
  if (text.includes("\u0000")) throw new Error(`${name} is a binary file I cannot read.`);
  return { name, kind: "text", text };
}
