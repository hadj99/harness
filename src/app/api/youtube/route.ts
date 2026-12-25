import { safeFetch } from "@/lib/guard";
import { decode } from "@/lib/html";

export const dynamic = "force-dynamic";

interface Player {
  videoDetails?: { title?: string; author?: string; shortDescription?: string };
  captions?: { playerCaptionsTracklistRenderer?: { captionTracks?: { baseUrl: string; languageCode: string; kind?: string }[] } };
}

export async function GET(req: Request) {
  const input = new URL(req.url).searchParams.get("url") ?? "";
  const id = /(?:v=|youtu\.be\/|shorts\/|live\/|embed\/)([\w-]{11})/.exec(input)?.[1];
  if (!id) return Response.json({ error: "Not a YouTube video link" }, { status: 400 });
  try {
    const res = await safeFetch("https://www.youtube.com/youtubei/v1/player", {
      method: "POST",
      headers: { "content-type": "application/json", "user-agent": "com.google.android.youtube/20.10.38 (Linux; U; Android 14)" },
      body: JSON.stringify({ context: { client: { clientName: "ANDROID", clientVersion: "20.10.38" } }, videoId: id }),
    });
    const j = JSON.parse(res.body) as Player;
    const tracks = j.captions?.playerCaptionsTracklistRenderer?.captionTracks ?? [];
    const track =
      tracks.find((t) => t.languageCode.startsWith("en") && t.kind !== "asr") ??
      tracks.find((t) => t.languageCode.startsWith("en")) ??
      tracks[0];
    let transcript = "";
    if (track && new URL(track.baseUrl).hostname.endsWith("youtube.com")) {
      const xml = (await safeFetch(track.baseUrl)).body;
      transcript = [...xml.matchAll(/<(?:p|text)\b[^>]*>([\s\S]*?)<\/(?:p|text)>/g)]
        .map((m) => decode(decode(m[1].replace(/<[^>]+>/g, ""))))
        .join(" ")
        .replace(/\s+/g, " ")
        .trim();
    }
    const d = j.videoDetails;
    if (!d?.title && !transcript) {
      return Response.json({ error: "YouTube refused the request. Paste the transcript into Library → Teach instead." }, { status: 502 });
    }
    return Response.json({
      title: d?.title ?? id,
      author: d?.author ?? "",
      description: (d?.shortDescription ?? "").slice(0, 3000),
      transcript: transcript.slice(0, 80000),
    });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "YouTube failed" }, { status: 502 });
  }
}
